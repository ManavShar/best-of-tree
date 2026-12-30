// The Saboteur's part of a race. It writes attack scripts against versions A, B
// and C without knowing whose they are. The race runs the scripts and decides
// what was proven.
import fs from 'node:fs';
import path from 'node:path';
import { git } from './git.mjs';
import { findBox, runBoxed } from './box.mjs';
import { loadRace, readResults, readEvents, appendEvent, writeJson, readJson, checkLink } from './race.mjs';
import { clean } from './notes.mjs';
import { tricksOf } from './memory.mjs';
import { LAB, standing, shuffled, lettered, copyVersions, removeCopies } from './versions.mjs';
import { writeSaboteurBrief } from './brief.mjs';
import { oldAttacksFor } from './hybrid.mjs';

export const ATTACK_NAME = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;
const RUNNERS = { '.mjs': 'node', '.cjs': 'node', '.js': 'node', '.ts': 'node', '.py': 'python3', '.sh': 'bash', '.rb': 'ruby', '.php': 'php' };

export const runnerFor = (ext) => RUNNERS[ext];
const versionsFile = (folder) => path.join(folder, 'versions.json');
const sabotageFile = (folder) => path.join(folder, 'sabotage.json');
export const readVersions = (folder) => (fs.existsSync(versionsFile(folder)) ? readJson(versionsFile(folder)) : null);
export const readSabotage = (folder) => (fs.existsSync(sabotageFile(folder)) ? readJson(sabotageFile(folder)) : null);
export const arenaOf = (folder, letter) => path.join(folder, 'arena', letter);

// The latest note wins, so the Saboteur can correct itself.
export function attacksOf(folder) {
  const attacks = new Map();
  for (const { type, at, rival, ...attack } of readEvents(folder)) if (type === 'attack') attacks.set(attack.name, attack);
  return [...attacks.values()];
}

function scriptFor(folder, letter, name) {
  const lab = path.join(arenaOf(folder, letter), LAB);
  if (!fs.existsSync(lab)) return null;
  const file = fs.readdirSync(lab).find((f) => path.parse(f).name === name && RUNNERS[path.extname(f)]);
  return file ? path.join(lab, file) : null;
}

export function missingScripts(folder) {
  const { letters } = readVersions(folder);
  return attacksOf(folder).flatMap((a) => Object.keys(letters).filter((l) => !scriptFor(folder, l, a.name)).map((l) => `${a.name} on version ${l}`));
}

export async function startSabotage(root, id) {
  const race = loadRace(root, id);
  const results = readResults(race.folder);
  if (!results) throw new Error('Finish the race first.');
  if (readVersions(race.folder)) throw new Error('The Saboteur has already been called for this race.');

  const { targets, skipped } = standing(race, results);
  if (!targets.length) throw new Error('No version is left to attack.');
  const letters = lettered(shuffled(targets));
  const home = path.join(race.folder, 'arena');
  copyVersions(root, race, letters, home);
  try {
    const box = await findBox(race.folder);
    const versions = Object.entries(letters).map(([letter, rivalId]) => ({ letter, tree: path.join(home, letter), files: results.rivals.find((r) => r.id === rivalId).files }));
    // In a duel the old attacks have been run already, so only new ones count.
    const tricks = race.memory === false || race.parent ? [] : tricksOf(root);
    const tried = race.parent ? readSabotage(loadRace(root, race.parent).folder)?.attacks || [] : [];
    const brief = writeSaboteurBrief(race, versions, LAB, { tricks, tried });
    writeJson(versionsFile(race.folder), { box, letters, skipped, tricks: tricks.map((t) => t.key) });
    appendEvent(race.folder, { type: 'called', who: 'saboteur' });
    return { race: id, brief, lockedBox: box, versions: Object.keys(letters), skipped };
  } catch (error) {
    removeCopies(root, letters, home);
    throw error;
  }
}

// Every run starts from the version exactly as its rival left it.
export function freshen(root, tree) {
  checkLink(root, tree);
  git(tree, ['reset', '-q', '--hard', 'HEAD']);
  git(tree, ['clean', '-ffdxq', '-e', LAB, '-e', 'node_modules']);
}

// A script has to say what it saw. A crash, a timeout or a missing import is
// not a break, it's a script that doesn't work.
export function readVerdict(run) {
  const last = run.stdout.trimEnd().split('\n').at(-1) || '';
  const match = /^(BROKEN|HELD)\b[:\s-]*(.*)$/.exec(last.trim());
  if (run.status !== 'passed' || !match) return { outcome: 'unproven', saw: '' };
  return { outcome: match[1] === 'BROKEN' ? 'broke' : 'held', saw: clean(match[2], 200) };
}

async function runOnce(root, folder, versions, letter, name) {
  const script = scriptFor(folder, letter, name);
  if (!script) throw new Error(`There is no ${name} script for version ${letter}.`);
  const text = fs.readFileSync(script, 'utf8');
  if (!text.includes('BROKEN') || !text.includes('HELD')) {
    return { outcome: 'unproven', saw: '', output: 'The script must be able to print either BROKEN or HELD, depending on what it sees.' };
  }
  const tree = arenaOf(folder, letter);
  freshen(root, tree);
  const run = await runBoxed(versions.box, tree, [RUNNERS[path.extname(script)], path.join(LAB, path.basename(script))]);
  return { ...readVerdict(run), output: run.status === 'timeout' ? `${run.tail}\nStopped after 30 seconds.` : run.tail };
}

export async function tryAttack(root, id, letter, name) {
  const { folder } = loadRace(root, id);
  const versions = readVersions(folder);
  if (!versions || readSabotage(folder)) throw new Error('The Saboteur is not at work in this race.');
  if (!versions.letters[letter]) throw new Error(`There is no version ${letter}.`);
  if (!ATTACK_NAME.test(name || '')) throw new Error('That is not an attack name.');
  return runOnce(root, folder, versions, letter, name);
}

export async function verifySabotage(root, id) {
  const race = loadRace(root, id);
  const { folder } = race;
  if (readSabotage(folder)) return readSabotage(folder);
  const versions = readVersions(folder);
  if (!versions) throw new Error('Call the Saboteur first.');
  const attacks = attacksOf(folder).map((attack) => ({ ...attack, results: {} }));

  const attackVersion = async ([letter, rivalId]) => {
    for (const attack of attacks) {
      const script = scriptFor(folder, letter, attack.name);
      if (!script) {
        attack.results[rivalId] = { outcome: 'not tried', saw: '' };
        continue;
      }
      const first = await runOnce(root, folder, versions, letter, attack.name);
      const second = await runOnce(root, folder, versions, letter, attack.name);
      const agreed = first.outcome === second.outcome;
      const proof = path.join(folder, 'proof', attack.name, `${rivalId}${path.extname(script)}`);
      fs.mkdirSync(path.dirname(proof), { recursive: true });
      fs.copyFileSync(script, proof);
      attack.results[rivalId] = { outcome: agreed ? first.outcome : 'unproven', saw: agreed ? second.saw : '', proof: path.relative(root, proof) };
    }
  };
  const all = Object.entries(versions.letters);
  // Only bubblewrap gives each script its own localhost. Elsewhere two scripts
  // could fight over a port, so take turns.
  if (versions.box === 'bubblewrap') await Promise.all(all.map(attackVersion));
  else for (const one of all) await attackVersion(one);

  if (race.parent) attacks.push(...oldAttacksFor(root, race));
  const saved = { box: versions.box, skipped: versions.skipped, attacks };
  writeJson(sabotageFile(folder), saved);
  appendEvent(folder, { type: 'sabotage', broke: attacks.filter((a) => Object.values(a.results).some((r) => r.outcome === 'broke')).length });
  removeArena(root, folder);
  return saved;
}

export function removeArena(root, folder) {
  removeCopies(root, readVersions(folder)?.letters, path.join(folder, 'arena'));
}
