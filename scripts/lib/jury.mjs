// The jury's part of a race. Two jurors judge the same versions separately, in
// opposite orders and under different letters. They rule on the Saboteur's
// breaks and rank the versions. The race turns that into a recommendation, and
// the user makes the choice.
import fs from 'node:fs';
import path from 'node:path';
import { git } from './git.mjs';
import { JURORS, loadRace, readResults, readEvents, appendEvent, writeJson, readJson } from './race.mjs';
import { readSabotage, readVersions } from './sabotage.mjs';
import { LAB, standing, shuffled, lettered, copyVersions, removeCopies } from './versions.mjs';
import { writeJurorBrief } from './brief.mjs';

export const CHANGES = '__changes__.diff';
const benchFile = (folder) => path.join(folder, 'bench.json');
const verdictFile = (folder) => path.join(folder, 'verdict.json');
export const readBench = (folder) => (fs.existsSync(benchFile(folder)) ? readJson(benchFile(folder)) : null);
export const readVerdictFile = (folder) => (fs.existsSync(verdictFile(folder)) ? readJson(verdictFile(folder)) : null);
export const seatOf = (folder, juror) => path.join(folder, 'jury', juror);
export const lettersIn = (value) => String(value ?? '').toUpperCase().split(/[^A-Z]+/).filter(Boolean);

export function startJury(root, id) {
  const race = loadRace(root, id);
  const { folder } = race;
  const results = readResults(folder);
  if (!results) throw new Error('Finish the race first.');
  if (readVersions(folder) && !readSabotage(folder)) throw new Error('The Saboteur is still at work. Verify its attacks first.');
  if (readBench(folder) || readVerdictFile(folder)) throw new Error('The jury has already been called for this race.');
  const { targets, skipped } = standing(race, results);
  if (targets.length < 2) {
    const verdict = { rulings: [], ruledOut: skipped, recommended: targets.length ? { id: targets[0], margin: 'only one left' } : null, split: [], jurors: [] };
    writeJson(verdictFile(folder), verdict);
    appendEvent(folder, { type: 'verdict' });
    return { race: id, jurors: [], note: targets.length ? 'Only one version is left standing, so there is nothing to compare.' : 'No version is left standing.' };
  }

  const sabotage = readSabotage(folder);
  const order = shuffled(targets);
  const bench = {};
  const briefs = [];
  try {
    for (const juror of JURORS) {
      const letters = lettered(juror === JURORS[0] ? order : [...order].reverse());
      const letterOf = Object.fromEntries(Object.entries(letters).map(([letter, rivalId]) => [rivalId, letter]));
      bench[juror] = { letters, breaks: {} };
      const home = seatOf(folder, juror);
      copyVersions(root, race, letters, home);

      const attacks = (sabotage?.attacks || []).map((attack) => {
        const seen = Object.entries(attack.results).filter(([rivalId]) => letterOf[rivalId]);
        for (const [rivalId, result] of seen) if (result.proof) fs.copyFileSync(path.join(root, result.proof), path.join(home, letterOf[rivalId], LAB, `${attack.name}${path.extname(result.proof)}`));
        const by = (outcome) => seen.filter(([, r]) => r.outcome === outcome).map(([rivalId, r]) => ({ letter: letterOf[rivalId], saw: r.saw, file: path.join(home, letterOf[rivalId], LAB, `${attack.name}${path.extname(r.proof || '')}`) })).sort((a, b) => a.letter.localeCompare(b.letter));
        return { ...attack, broke: by('broke'), held: by('held') };
      });
      for (const attack of attacks) if (attack.broke.length) bench[juror].breaks[attack.name] = attack.broke.map((b) => b.letter);

      const versions = Object.entries(letters).map(([letter, rivalId]) => {
        const tree = path.join(home, letter);
        const { branch } = race.rivals.find((r) => r.id === rivalId);
        fs.writeFileSync(path.join(tree, CHANGES), git(root, ['diff', '--no-color', '--no-ext-diff', '--no-textconv', race.base, branch]));
        return { letter, tree, result: results.rivals.find((r) => r.id === rivalId) };
      });
      briefs.push({ juror, brief: writeJurorBrief(race, juror, versions, attacks, { changes: CHANGES, attacked: Boolean(sabotage) }) });
    }
    writeJson(benchFile(folder), bench);
    appendEvent(folder, { type: 'called', who: 'jury' });
  } catch (error) {
    for (const juror of JURORS) removeCopies(root, bench[juror]?.letters, seatOf(folder, juror));
    throw error;
  }
  return { race: id, jurors: briefs, ruledOutAlready: skipped };
}

// A citation is a real line of that version, an attack that was run on it, or
// its test result.
export function checkCitation(folder, juror, letter, cite) {
  const text = String(cite ?? '').trim();
  if (text === 'tests') return text;
  const attack = /^attack:([a-z0-9-]+)$/.exec(text);
  if (attack) {
    const result = readSabotage(folder)?.attacks.find((a) => a.name === attack[1])?.results[readBench(folder)[juror].letters[letter]];
    if (!['broke', 'held'].includes(result?.outcome)) throw new Error(`"${text}" is not an attack with a result for version ${letter}.`);
    return text;
  }
  const line = /^(.+?):(\d+)(?:-\d+)?$/.exec(text);
  if (!line) throw new Error('"cite" must be path:line, attack:name or tests.');
  const tree = fs.realpathSync(path.join(seatOf(folder, juror), letter));
  // Accept a full path too, but keep the short one: the full one holds a letter.
  const file = path.resolve(tree, line[1]);
  if (!fs.existsSync(file) || !fs.realpathSync(file).startsWith(tree + path.sep) || !fs.statSync(file).isFile()) throw new Error(`Version ${letter} has no file ${line[1]}.`);
  const count = fs.readFileSync(file, 'utf8').split('\n').length;
  if (Number(line[2]) < 1 || Number(line[2]) > count) throw new Error(`${line[1]} in version ${letter} has only ${count} lines.`);
  return `${path.relative(tree, file)}:${line[2]}`;
}

const notesOf = (folder, juror, type) => readEvents(folder).filter((e) => e.rival === juror && e.type === type);

// attack → letter → the juror's latest ruling
function rulingsOf(folder, juror) {
  const rulings = {};
  for (const note of notesOf(folder, juror, 'ruling')) for (const letter of note.versions) (rulings[note.attack] ||= {})[letter] = note;
  return rulings;
}

export function outstanding(folder, juror) {
  const { breaks } = readBench(folder)[juror];
  const rulings = rulingsOf(folder, juror);
  const left = [];
  for (const [attack, letters] of Object.entries(breaks)) {
    const open = letters.filter((l) => !rulings[attack]?.[l]);
    if (open.length) left.push(`a ruling on ${attack} for ${open.join(', ')}`);
  }
  if (!notesOf(folder, juror, 'verdict').length) left.push('your verdict');
  return left;
}

const WEIGHT = ['dismissed', 'minor', 'serious'];

export function reachVerdict(root, id) {
  const race = loadRace(root, id);
  const { folder } = race;
  if (readVerdictFile(folder)) return readVerdictFile(folder);
  const bench = readBench(folder);
  if (!bench) throw new Error('Call the jury first.');
  const { skipped } = standing(race, readResults(folder));

  const present = JURORS.filter((juror) => notesOf(folder, juror, 'verdict').length);
  if (!present.length) throw new Error('No juror has given a verdict yet.');
  const jurors = present.map((juror) => {
    const { letters } = bench[juror];
    const said = notesOf(folder, juror, 'verdict').at(-1);
    return {
      juror,
      ranking: said.ranking.map((l) => letters[l]),
      margin: said.margin,
      why: named(said.why, letters, race),
      points: notesOf(folder, juror, 'point').map((p) => ({ rival: letters[p.version], side: p.side, point: named(p.point, letters, race), cite: p.cite })),
    };
  });

  // Where jurors differ, the milder ruling counts. A version is out only if
  // nobody on the jury doubts that the break is serious.
  const rulings = [];
  for (const attack of readSabotage(folder)?.attacks || []) {
    for (const [rivalId, result] of Object.entries(attack.results)) {
      if (result.outcome !== 'broke') continue;
      const views = present.flatMap((juror) => {
        const letter = Object.keys(bench[juror].letters).find((l) => bench[juror].letters[l] === rivalId);
        const view = rulingsOf(folder, juror)[attack.name]?.[letter];
        return view ? [{ ruling: view.ruling, why: named(view.why, bench[juror].letters, race) }] : [];
      });
      if (!views.length) continue;
      views.sort((a, b) => WEIGHT.indexOf(a.ruling) - WEIGHT.indexOf(b.ruling));
      rulings.push({ attack: attack.name, title: attack.title, rival: rivalId, ruling: views[0].ruling, why: views[0].why, agreed: views.every((v) => v.ruling === views[0].ruling) });
    }
  }

  const ruledOut = [...skipped];
  for (const r of rulings) {
    if (r.ruling !== 'serious') continue;
    const known = ruledOut.find((o) => o.id === r.rival);
    const reason = `the Saboteur proved a serious break: ${r.title}`;
    if (known) known.reason += `; ${r.title}`;
    else ruledOut.push({ id: r.rival, reason });
  }

  const out = new Set(ruledOut.map((r) => r.id));
  const picks = [...new Set(jurors.map((j) => j.ranking.find((r) => !out.has(r))).filter(Boolean))];
  const verdict = {
    rulings,
    ruledOut,
    recommended: picks.length === 1 ? { id: picks[0], margin: jurors.length === JURORS.length && jurors.every((j) => j.margin === 'clear') ? 'clear' : 'close' } : null,
    split: picks.length > 1 ? picks : [],
    jurors,
  };
  writeJson(verdictFile(folder), verdict);
  appendEvent(folder, { type: 'verdict' });
  removeBench(root, folder);
  return verdict;
}

// Jurors only know letters, so put the names in once they are done. Only
// "version B" and "versions B and C" are safe to replace: a lone letter could
// be a word, a grade or a programming language.
export function named(text, letters, race) {
  const name = (letter) => race.rivals.find((r) => r.id === letters[letter])?.name.replace(/^The /, 'the ') || letter;
  return text.replace(/\b(v)ersions? ([A-H](?:(?:, | and |, and | or )[A-H])*)(?![\w])/gi, (all, v, list) =>
    /\b[a-h]\b/.test(list) ? all : list.replace(/[A-H]/g, name).replace(/^t/, v === 'V' ? 'T' : 't'));
}

export function removeBench(root, folder) {
  const bench = readBench(folder);
  for (const juror of JURORS) removeCopies(root, bench?.[juror]?.letters, seatOf(folder, juror));
}
