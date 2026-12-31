// A hybrid starts from one version of a race and takes in parts of others. It
// then has to prove itself: against the attacks from the race, and in a duel
// with the version it grew from. The duel is a race of its own with two
// versions, linked to the first one, so all the usual steps work on it.
import fs from 'node:fs';
import path from 'node:path';
import { git, runGit } from './git.mjs';
import { HOME, fingerprint, runTests } from './project.mjs';
import { runBoxed } from './box.mjs';
import { LAB } from './versions.mjs';
import { linkPackages } from './copies.mjs';
import { clean } from './notes.mjs';
import { RACE_ID, loadRace, readEvents, readResults, readMap, readJson, writeJson, appendEvent, commitVersion, measuredCost } from './race.mjs';
import { readSabotage, readVersions, freshen, readVerdict, runnerFor } from './sabotage.mjs';
import { readVerdictFile } from './jury.mjs';
import { writeHybridBrief } from './brief.mjs';

export const HYBRID = 'hybrid';
const MOST = 4;
// Jurors and the Saboteur see this in their paths, so it mustn't say "hybrid".
export const duelOf = (id) => `${id}-duel`;
const folderOf = (root, id) => path.join(root, HOME, 'races', id);
export const loadDuel = (root, id) => (RACE_ID.test(id) && fs.existsSync(path.join(folderOf(root, duelOf(id)), 'race.json')) ? loadRace(root, duelOf(id)) : null);
const oldFile = (folder) => path.join(folder, 'old.json');
export const readOld = (folder) => (fs.existsSync(oldFile(folder)) ? readJson(oldFile(folder)) : null);
export const partNotes = (folder) => readEvents(folder).filter((e) => e.type === 'part');

const bare = (name) => name.replace(/^The /, 'the ');
const dismissed = (verdict, attack, rival) => Boolean(verdict?.rulings.some((r) => r.attack === attack && r.rival === rival && r.ruling === 'dismissed'));

function baseOf(root, id, wanted) {
  const race = loadRace(root, id);
  if (race.parent) throw new Error('This is the duel of a hybrid already. A hybrid can’t grow from a hybrid.');
  const results = readResults(race.folder);
  if (!results) throw new Error('This race has not finished yet.');
  const verdict = readVerdictFile(race.folder);
  const built = results.rivals.filter((r) => r.outcome === 'built').map((r) => r.id);
  const base = wanted || verdict?.recommended?.id;
  if (!base) throw new Error(`Say which version to start from: ${(verdict?.split.length ? verdict.split : built).join(' or ')}.`);
  if (!built.includes(base)) throw new Error(`"${base}" has no version to start from. There is ${built.join(', ')}.`);
  return { race, results, verdict, base, built };
}

// What the others did better, from the evidence of the race and nothing else.
export function partsOf(root, id, wanted) {
  const { race, verdict, base, built } = baseOf(root, id, wanted);
  const others = built.filter((r) => r !== base);
  const fixes = (readSabotage(race.folder)?.attacks || [])
    .filter((a) => a.results[base]?.outcome === 'broke' && !dismissed(verdict, a.name, base))
    .map((a) => ({
      attack: a.name,
      title: a.title,
      expected: a.expected,
      saw: a.results[base].saw,
      ruling: verdict?.rulings.find((r) => r.attack === a.name && r.rival === base)?.ruling || a.severity,
      solvedBy: others.filter((r) => a.results[r]?.outcome === 'held').map((r) => ({ rival: r, saw: a.results[r].saw })),
    }));
  const ideas = [];
  for (const juror of verdict?.jurors || []) for (const p of juror.points) if (p.side === 'for' && others.includes(p.rival)) ideas.push({ rival: p.rival, point: p.point, said: juror.juror });
  const splits = (readMap(race.folder) || []).filter((row) => row.result === 'split' && row.cells[base]).map((row) => ({ question: row.question, base: row.cells[base].label, others: Object.fromEntries(others.filter((r) => row.cells[r]).map((r) => [r, row.cells[r].label])) }));
  return {
    race: id,
    base,
    worthOffering: fixes.some((f) => f.solvedBy.length),
    alreadyMade: Boolean(loadDuel(root, id)),
    fixes: fixes.filter((f) => f.solvedBy.length),
    nobodySolved: fixes.filter((f) => !f.solvedBy.length).map((f) => f.title),
    jurorsLiked: ideas,
    splits,
    cost: measuredCost(root),
  };
}

// One part per line: "fix | attack-name | rival | what to bring in",
// "idea | rival | what to bring in" or "own | what the user wants".
export function parseParts(text) {
  return String(text).split('\n').map((l) => l.trim()).filter(Boolean).map((line, i) => {
    const [kind, ...rest] = line.split('|').map((p) => p.trim());
    const shape = { fix: ['attack', 'from', 'text'], idea: ['from', 'text'], own: ['text'] }[kind];
    if (!shape || rest.length !== shape.length || rest.some((r) => !r)) throw new Error(`Part ${i + 1} should look like: fix | attack-name | rival | what to bring in. Or: idea | rival | what to bring in. Or: own | what the user wants.`);
    return { number: i + 1, kind, ...Object.fromEntries(shape.map((key, k) => [key, key === 'text' ? clean(rest[k], 200) : rest[k]])) };
  });
}

export function startHybrid(root, id, wanted, { parts: text, quick = false, now = new Date() }) {
  const { race, verdict, base, built } = baseOf(root, id, wanted);
  if (loadDuel(root, id)) throw new Error('This race has a hybrid already.');
  const parts = parseParts(text);
  if (!parts.length) throw new Error('A hybrid needs at least one part.');
  if (parts.length > MOST) throw new Error(`A hybrid can take ${MOST} parts at most. Beyond that, a new race is the better idea.`);
  const attacks = readSabotage(race.folder)?.attacks || [];
  for (const part of parts) {
    if (part.kind !== 'own' && (part.from === base || !built.includes(part.from))) throw new Error(`Part ${part.number}: "${part.from}" has no other version to take this from.`);
    if (part.kind !== 'fix') continue;
    const attack = attacks.find((a) => a.name === part.attack);
    if (attack?.results[base]?.outcome !== 'broke' || dismissed(verdict, part.attack, base)) throw new Error(`Part ${part.number}: "${part.attack}" didn't get into ${base}'s version.`);
    if (attack.results[part.from].outcome !== 'held') throw new Error(`Part ${part.number}: ${part.from}'s version didn't hold against "${part.attack}" either.`);
  }

  const entry = race.rivals.find((r) => r.id === base);
  const donors = [...new Set(parts.map((p) => p.from).filter(Boolean))].map((r) => race.rivals.find((x) => x.id === r));
  for (const { branch, name } of [entry, ...donors]) if (!runGit(root, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`]).ok) throw new Error(`The branch with ${bare(name)}'s version is gone, so nothing can be built from it.`);

  const duel = duelOf(id);
  const folder = folderOf(root, duel);
  const seat = (rival) => ({ tree: path.join(folder, 'trees', rival), brief: path.join(folder, 'briefs', `${rival}.md`), memories: [], history: [] });
  const { name, belief, color, sign, from } = entry;
  const branch = `bestoftree/${id}/${HYBRID}`;
  const linked = {
    id: duel, parent: id, task: race.task, base: race.base, memory: race.memory, testCommand: race.testCommand, baseline: race.baseline,
    root, project: fingerprint(root), startedAt: now.toISOString(), grewFrom: base, quick, parts,
    rivals: [
      { id: base, name, belief, color, ...(sign && { sign }), from, branch: entry.branch, ...seat(base) },
      { id: HYBRID, name: 'The Hybrid', belief, color, branch, ...seat(HYBRID) },
    ],
  };
  const made = [];
  const copy = (tree, ...args) => {
    git(root, ['worktree', 'add', ...args]);
    made.push(tree);
  };
  try {
    fs.mkdirSync(folder, { recursive: true });
    const [old, fresh] = linked.rivals;
    copy(old.tree, '--detach', old.tree, entry.branch);
    copy(fresh.tree, '-b', branch, fresh.tree, entry.branch);
    // Packages the rival installed aren't in git.
    const packages = path.join(entry.tree, 'node_modules');
    for (const { tree } of linked.rivals) linkPackages(root, tree);
    if (fs.existsSync(packages)) for (const { tree } of linked.rivals) if (!fs.existsSync(path.join(tree, 'node_modules'))) fs.symlinkSync(packages, path.join(tree, 'node_modules'), 'junction');
    const lent = donors.map((donor) => {
      const tree = path.join(folder, 'lent', donor.id);
      copy(tree, '--detach', tree, donor.branch);
      const changes = path.join(folder, 'lent', `${donor.id}.diff`);
      fs.writeFileSync(changes, git(root, ['diff', '--no-color', '--no-ext-diff', '--no-textconv', race.base, donor.branch]));
      return { ...donor, lent: tree, changes };
    });
    writeJson(path.join(folder, 'race.json'), linked);
    writeHybridBrief({ ...linked, folder }, fresh, {
      // Who they are comes from their brief in the race, so it's still the same
      // character even if the user has removed that rival since.
      character: fs.readFileSync(entry.brief, 'utf8').split(/^# The task$/m)[0].trim(),
      parts: parts.map((p) => {
        const attack = attacks.find((a) => a.name === p.attack);
        return { ...p, donor: lent.find((d) => d.id === p.from), ...(attack && { title: attack.title, expected: attack.expected, saw: attack.results[base].saw, theirs: attack.results[p.from].saw }) };
      }),
      files: git(root, ['ls-tree', '-r', '--name-only', '-z', entry.branch]).split('\0').filter(Boolean),
    });
    appendEvent(folder, { type: 'start', task: race.task, rivals: [HYBRID] });
    return { race: duel, builder: name, brief: fresh.brief, parts: parts.length, quick, oldAttacks: attacks.filter((a) => a.results[base]?.proof).length };
  } catch (error) {
    for (const tree of made) runGit(root, ['worktree', 'remove', '--force', tree]);
    runGit(root, ['branch', '-D', branch]);
    fs.rmSync(folder, { recursive: true, force: true });
    throw error;
  }
}

// Runs the tests, and every attack of the race that has a script for the
// version the hybrid grew from. Tells the builder once what went wrong.
export async function recheck(root, id, { timeoutMs } = {}) {
  const duel = loadRace(root, id);
  if (!duel.parent) throw new Error('Only a hybrid is rechecked.');
  if (readResults(duel.folder)) throw new Error('This hybrid is finished already.');
  const parent = loadRace(root, duel.parent);
  const entry = duel.rivals.find((r) => r.id === HYBRID);
  commitVersion(root, duel, entry);
  const commit = git(entry.tree, ['rev-parse', 'HEAD']).trim();
  const before = readOld(duel.folder);
  const tries = (before?.tries || 0) + 1;
  const tests = await runTests(entry.tree, duel.testCommand, { timeoutMs });

  const verdict = readVerdictFile(parent.folder);
  const box = readVersions(parent.folder)?.box ?? null;
  const ring = path.join(duel.folder, 'ring');
  if (fs.existsSync(ring)) runGit(root, ['worktree', 'remove', '--force', ring]);
  const attacks = [];
  const known = (readSabotage(parent.folder)?.attacks || []).filter((a) => ['broke', 'held'].includes(a.results[duel.grewFrom]?.outcome) && a.results[duel.grewFrom].proof);
  if (known.length) {
    git(root, ['worktree', 'add', '--detach', ring, commit]);
    try {
      fs.mkdirSync(path.join(ring, LAB));
      linkPackages(root, ring);
      const packages = path.join(entry.tree, 'node_modules');
      if (fs.existsSync(packages) && !fs.existsSync(path.join(ring, 'node_modules'))) fs.symlinkSync(fs.realpathSync(packages), path.join(ring, 'node_modules'), 'junction');
      for (const attack of known) {
        const was = attack.results[duel.grewFrom];
        const script = path.join(root, was.proof);
        const ext = path.extname(script);
        const runs = [];
        for (let i = 0; i < 2 && fs.existsSync(script); i += 1) {
          freshen(root, ring);
          fs.copyFileSync(script, path.join(ring, LAB, `${attack.name}${ext}`));
          runs.push(readVerdict(await runBoxed(box, ring, [runnerFor(ext), path.join(LAB, `${attack.name}${ext}`)])));
        }
        const agreed = runs.length === 2 && runs[0].outcome === runs[1].outcome;
        const { name, title, kind, severity, expected, because } = attack;
        attacks.push({
          name, title, kind, severity, expected, because, proof: was.proof,
          part: duel.parts.find((p) => p.attack === name)?.number ?? null,
          thrownOut: dismissed(verdict, name, duel.grewFrom),
          before: was.outcome, sawBefore: was.saw, after: agreed ? runs[1].outcome : 'unproven', saw: agreed ? runs[1].saw : '',
        });
      }
    } finally {
      runGit(root, ['worktree', 'remove', '--force', ring]);
    }
  }
  const reported = new Set(partNotes(duel.folder).map((p) => p.part));
  const leftOut = new Set(partNotes(duel.folder).filter((p) => p.did === 'left out').map((p) => p.part));
  const wrong = [];
  if (['failed', 'timeout'].includes(tests.status) && duel.baseline.status === 'passed') wrong.push(`The tests ${tests.status === 'failed' ? 'fail' : 'did not finish'}:\n${tests.tail.slice(-1500)}`);
  for (const a of attacks) {
    if (a.part && a.after === 'broke' && !leftOut.has(a.part)) wrong.push(`Part ${a.part} doesn't work yet. "${a.title}" still gets in. It should: ${a.expected} What happened: ${a.saw || 'no detail'}`);
    else if (a.before === 'held' && a.after === 'broke') wrong.push(`Your old version held against "${a.title}" and this one doesn't. It should: ${a.expected} What happened: ${a.saw || 'no detail'}`);
    else if (a.after === 'unproven') wrong.push(`The check for "${a.title}" can't use your version any more. Keep the names, files and ways of calling that your old version had.`);
  }
  const missing = duel.parts.filter((p) => !reported.has(p.number)).map((p) => p.number);
  if (missing.length) wrong.push(`You haven't said what became of part ${missing.join(' and ')}. Log it.`);
  const grown = git(root, ['diff', '--numstat', '--no-renames', '-z', `refs/heads/${duel.rivals.find((r) => r.id === duel.grewFrom).branch}`, commit]).split('\0').filter(Boolean).map((line) => line.split('\t'));
  const sum = (i) => grown.reduce((n, row) => n + (Number(row[i]) || 0), 0);
  const old = { commit, tries, tests: tests.status, grown: { files: grown.length, added: sum(0), removed: sum(1) }, attacks };
  writeJson(oldFile(duel.folder), old);
  appendEvent(duel.folder, { type: 'rechecked', tries, closed: attacks.filter((a) => a.before === 'broke' && a.after === 'held').length, fine: !wrong.length });
  const titles = (test) => attacks.filter(test).map((a) => a.title);
  return {
    tests: tests.status,
    closed: titles((a) => a.before === 'broke' && a.after === 'held'),
    stillOpen: titles((a) => a.before === 'broke' && a.after === 'broke'),
    newlyBroken: titles((a) => a.before === 'held' && a.after === 'broke'),
    couldNotBeChecked: titles((a) => a.after === 'unproven'),
    sendBack: wrong.length && tries < 2 ? `Your version isn't there yet:\n\n${wrong.map((w) => `- ${w}`).join('\n')}\n\nFix this in the same folder, run the tests, log what changed, and finish.` : null,
  };
}

// The duel only makes sense for exactly what was checked.
export function mustBeChecked(root, id) {
  const duel = loadRace(root, id);
  if (!duel.parent || readResults(duel.folder)) return;
  const { tree } = duel.rivals.find((r) => r.id === HYBRID);
  const old = readOld(duel.folder);
  if (!old) throw new Error('Run "recheck" first.');
  if (git(tree, ['rev-parse', 'HEAD']).trim() !== old.commit || git(tree, ['status', '--porcelain', '--', '.', ':(exclude,glob)**/node_modules']).trim()) throw new Error('The hybrid has changed since it was checked. Run "recheck" again.');
}

// The old attacks as evidence for the jury, next to the new ones.
export function oldAttacksFor(root, duel) {
  return (readOld(duel.folder)?.attacks || []).filter((a) => !a.thrownOut).map((a) => ({
    name: a.name, title: a.title, kind: a.kind, severity: a.severity, expected: a.expected, because: a.because, again: true,
    results: { [duel.grewFrom]: { outcome: a.before, saw: a.sawBefore, proof: a.proof }, [HYBRID]: { outcome: a.after, saw: a.saw, proof: a.proof } },
  }));
}
