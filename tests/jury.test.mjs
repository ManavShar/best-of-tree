import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { makeProject, write, sh, TRIO } from './helpers.mjs';
import { startRace, finishRace, chooseVersion, applyVersion, JURORS } from '../scripts/lib/race.mjs';
import { logNotes } from '../scripts/lib/notes.mjs';
import { startSabotage, verifySabotage, readVersions, arenaOf } from '../scripts/lib/sabotage.mjs';
import { startJury, reachVerdict, readBench, seatOf, named, CHANGES } from '../scripts/lib/jury.mjs';
import { LAB } from '../scripts/lib/versions.mjs';
import { judge, JUROR_AGENT } from '../scripts/lib/guard.mjs';
import { logCommand, tryCommand } from '../scripts/lib/brief.mjs';
import { report, mergePoints } from '../scripts/lib/report.mjs';

const HOOK = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'hook.mjs');

async function raced(t, { broken = [], attack = true } = {}) {
  const root = makeProject(t, { files: { 'logo.bin': '\u0000\u0001old' } });
  const race = await startRace({ cwd: root, task: 'price an order', rivals: TRIO });
  const tree = (id) => race.rivals.find((r) => r.id === id).tree;
  for (const id of TRIO) {
    const guard = id === 'paranoid' ? "if (!(n > 0)) throw new Error('no'); " : '';
    write(tree(id), 'src/price.js', `// a comment\nexport const price = (n) => { ${guard}return n * 100; };\n`);
    if (broken.includes(id)) write(tree(id), 'src/greet.js', 'export const greet = () => "broken";\n');
  }
  fs.writeFileSync(path.join(tree('paranoid'), 'logo.bin'), Buffer.from([0, 255, 128, 10, 0]));
  fs.rmSync(path.join(tree('paranoid'), 'package.json'));
  write(tree('paranoid'), 'package.json', JSON.stringify({ name: 'sample', type: 'module', scripts: { test: 'node --test' }, extra: 1 }));
  await finishRace(root, race.id);
  if (attack) {
    await startSabotage(root, race.id);
    const script = `import { price } from '../src/price.js';
let owed; try { owed = price(-3); } catch { owed = 0; }
console.log(owed < 0 ? 'BROKEN: owed ' + owed : 'HELD: refused');`;
    for (const letter of Object.keys(readVersions(race.folder).letters)) write(arenaOf(race.folder, letter), `${LAB}/minus.mjs`, script);
    logNotes(root, race.id, 'saboteur', [{ type: 'attack', name: 'minus', title: 'Order minus three', expected: 'Refuse it', because: 'money', severity: 'serious', kind: 'negative' }]);
    await verifySabotage(root, race.id);
  }
  return { root, race };
}

// Writes a juror's notes using rival ids, translating them to that juror's letters.
function serve(root, race, juror, { rulings = {}, ranking, margin = 'clear', more = [] }) {
  const { letters } = readBench(race.folder)[juror];
  const letterOf = (id) => Object.keys(letters).find((l) => letters[l] === id);
  return logNotes(root, race.id, juror, [
    ...Object.entries(rulings).map(([id, ruling]) => ({ type: 'ruling', attack: 'minus', versions: letterOf(id), ruling, why: `because of version ${letterOf(id)}` })),
    ...more.map((note) => ({ ...note, version: letterOf(note.version) })),
    { type: 'verdict', ranking: ranking.map(letterOf).join(','), margin, why: `Version ${letterOf(ranking[0])} is solid.` },
  ]);
}
const point = (version, side, cite) => ({ type: 'point', version, side, point: `a ${side} point`, cite });

test('two jurors get the same versions in opposite orders, without names', async (t) => {
  const { root, race } = await raced(t);
  const { jurors } = startJury(root, race.id);
  const bench = readBench(race.folder);
  assert.deepEqual(Object.values(bench['juror-1'].letters), Object.values(bench['juror-2'].letters).reverse());
  for (const { juror, brief } of jurors) {
    const text = fs.readFileSync(brief, 'utf8');
    assert.doesNotMatch(text, /minimalist|paranoid|speedrunner/i);
    assert.match(text, /Order minus three/);
    for (const letter of 'ABC') {
      const seat = path.join(seatOf(race.folder, juror), letter);
      assert.match(fs.readFileSync(path.join(seat, CHANGES), 'utf8'), /\+export const price/);
      assert.ok(fs.existsSync(path.join(seat, LAB, 'minus.mjs')), 'the proof is there to read');
      assert.doesNotMatch(fs.readFileSync(path.join(seat, CHANGES), 'utf8'), /minimalist|paranoid|speedrunner/i);
    }
  }
  assert.throws(() => startJury(root, race.id), /already been called/);
});

test('a serious break that both jurors confirm rules a version out', async (t) => {
  const { root, race } = await raced(t);
  startJury(root, race.id);
  serve(root, race, 'juror-1', { rulings: { minimalist: 'serious', speedrunner: 'serious' }, ranking: ['speedrunner', 'paranoid', 'minimalist'], more: [point('paranoid', 'for', 'attack:minus'), point('speedrunner', 'against', 'src/price.js:2')] });
  serve(root, race, 'juror-2', { rulings: { minimalist: 'serious', speedrunner: 'minor' }, ranking: ['speedrunner', 'minimalist', 'paranoid'], margin: 'close' });
  const verdict = reachVerdict(root, race.id);
  assert.deepEqual(verdict.ruledOut.map((r) => r.id), ['minimalist'], 'a doubt from one juror keeps the Speedrunner in');
  assert.deepEqual(verdict.recommended, { id: 'speedrunner', margin: 'close' });
  assert.equal(verdict.rulings.find((r) => r.rival === 'speedrunner').agreed, false);
  assert.match(verdict.jurors[0].why, /^The Speedrunner is solid/, 'letters become names');
  assert.equal(sh(root, 'worktree', 'list').split('\n').length, 4, 'the jury’s copies are gone');

  const text = report(root, race.id);
  assert.match(text, /RULED OUT: The Minimalist, because the Saboteur proved a serious break: Order minus three/);
  assert.match(text, /THE JURY RECOMMENDS: THE SPEEDRUNNER/);
  assert.match(text, /\+ a for point \[attack:minus\]/);
  assert.match(text, /BROKE \(serious\)\s+held\s+BROKE \(minor\)/);
  assert.match(text, /the jurors disagreed, so the milder ruling counts/);
  assert.doesNotMatch(text, /only the Saboteur's opinion/);
});

test('breaks the jury throws out no longer count', async (t) => {
  const { root, race } = await raced(t);
  startJury(root, race.id);
  for (const juror of JURORS) serve(root, race, juror, { rulings: { minimalist: 'dismissed', speedrunner: 'dismissed' }, ranking: TRIO });
  const verdict = reachVerdict(root, race.id);
  assert.deepEqual(verdict.ruledOut, []);
  assert.deepEqual(verdict.recommended, { id: 'minimalist', margin: 'clear' });
  assert.match(report(root, race.id), /jury threw the/);
});

test('jurors who disagree make a split jury, not a made-up winner', async (t) => {
  const { root, race } = await raced(t, { attack: false });
  startJury(root, race.id);
  serve(root, race, 'juror-1', { ranking: TRIO });
  serve(root, race, 'juror-2', { ranking: [...TRIO].reverse() });
  const verdict = reachVerdict(root, race.id);
  assert.equal(verdict.recommended, null);
  assert.deepEqual(verdict.split.sort(), ['minimalist', 'speedrunner']);
  const text = report(root, race.id);
  assert.match(text, /THE JURY IS SPLIT between/);
  assert.match(text, /Nobody attacked these versions/);
});

test('one missing juror is reported as one opinion', async (t) => {
  const { root, race } = await raced(t, { attack: false });
  startJury(root, race.id);
  assert.throws(() => reachVerdict(root, race.id), /No juror has given a verdict/);
  serve(root, race, 'juror-1', { ranking: TRIO });
  assert.equal(reachVerdict(root, race.id).recommended.margin, 'close');
  assert.match(report(root, race.id), /Only one juror gave a verdict/);
});

test('when everything is broken, nothing is recommended', async (t) => {
  const { root, race } = await raced(t, { broken: ['paranoid'] });
  startJury(root, race.id);
  for (const juror of JURORS) serve(root, race, juror, { rulings: { minimalist: 'serious', speedrunner: 'serious' }, ranking: ['minimalist', 'speedrunner'] });
  const verdict = reachVerdict(root, race.id);
  assert.equal(verdict.recommended, null);
  assert.equal(verdict.ruledOut.length, 3);
  assert.match(report(root, race.id), /RECOMMENDS NONE OF THEM/);
});

test('a single version left standing needs no jury', async (t) => {
  const { root, race } = await raced(t, { broken: ['paranoid', 'minimalist'], attack: false });
  const started = startJury(root, race.id);
  assert.deepEqual(started.jurors, []);
  assert.deepEqual(reachVerdict(root, race.id).recommended, { id: 'speedrunner', margin: 'only one left' });
  assert.match(report(root, race.id), /RECOMMENDS: THE SPEEDRUNNER\n {2}It is the only one left standing/);
});

test('no evidence, no point', async (t) => {
  const { root, race } = await raced(t);
  startJury(root, race.id);
  const log = (note) => () => logNotes(root, race.id, 'juror-1', [note]);
  const cite = (c) => log({ type: 'point', version: 'A', side: 'for', point: 'good', cite: c });
  assert.throws(cite('trust me'), /must be path:line, attack:name or tests/);
  assert.throws(cite(undefined), /must be path:line/);
  assert.throws(cite('src/nothing.js:1'), /has no file/);
  assert.throws(cite('src/price.js:99'), /has only 3 lines/);
  assert.throws(cite('src/price.js:0'), /has only/);
  assert.throws(cite('../B/src/price.js:1'), /has no file/);
  assert.throws(cite('/etc/hosts:1'), /has no file/);
  assert.throws(cite('attack:invented'), /not an attack with a result/);
  for (const fine of ['tests', 'attack:minus', 'src/price.js:2', 'src/price.js:1-2', path.join(seatOf(race.folder, 'juror-1'), 'A', 'src/price.js:2')]) cite(fine)();
  const { breaks } = readBench(race.folder)['juror-1'];
  const held = [...'ABC'].find((l) => !breaks.minus.includes(l));
  assert.throws(log({ type: 'ruling', attack: 'minus', versions: held, ruling: 'serious', why: 'x' }), /among those it broke/);
  assert.throws(log({ type: 'verdict', ranking: 'A,B', margin: 'clear', why: 'x' }), /every version once/);
  assert.throws(log({ type: 'verdict', ranking: 'A,B,B', margin: 'clear', why: 'x' }), /every version once/);
  assert.throws(log({ type: 'attack', name: 'x' }), /must be one of stage, ruling, point, verdict, say/);
});

test('jurors can read their own copies and nothing else', async (t) => {
  const { root, race } = await raced(t);
  const { jurors } = startJury(root, race.id);
  const base = { agent_type: JUROR_AGENT, agent_id: 'j1', cwd: root };
  const ask = (tool_name, tool_input) => judge({ ...base, tool_name, tool_input }).decision;
  assert.equal(ask('Read', { file_path: jurors[0].brief }), undefined);
  const mine = path.join(seatOf(race.folder, 'juror-1'), 'A/src/price.js');
  assert.equal(ask('Read', { file_path: mine }), undefined);
  for (const file_path of [jurors[1].brief, path.join(seatOf(race.folder, 'juror-2'), 'A/src/price.js'), path.join(race.folder, 'bench.json'), path.join(race.folder, 'events.jsonl'), path.join(race.rivals[0].tree, 'src/price.js'), path.join(root, 'src/greet.js')]) {
    assert.equal(ask('Read', { file_path }), 'deny', file_path);
  }
  assert.equal(ask('Write', { file_path: mine }), 'deny');
  assert.equal(ask('Bash', { command: `${logCommand(race, 'juror-1')} <<'NOTES'\n{}\nNOTES` }), 'allow');
  for (const command of ['ls', `${tryCommand(race)} A minus`, `${logCommand(race, 'juror-2')} <<'NOTES'\n{}\nNOTES`]) assert.equal(ask('Bash', { command }), 'deny', command);

  const stop = (more = {}) => spawnSync('node', [HOOK, 'usage'], { input: JSON.stringify({ ...base, ...more }), encoding: 'utf8' }).stdout;
  assert.match(stop(), /Still to do: a ruling on minus for .*; your verdict/);
  assert.equal(stop({ stop_hook_active: true }), '');
  serve(root, race, 'juror-1', { rulings: { minimalist: 'minor', speedrunner: 'minor' }, ranking: TRIO });
  assert.equal(stop(), '');
});

test('the user’s choice is recorded, and applying it leaves the commit to them', async (t) => {
  const { root, race } = await raced(t, { attack: false });
  startJury(root, race.id);
  for (const juror of JURORS) serve(root, race, juror, { ranking: TRIO });
  reachVerdict(root, race.id);
  const choice = chooseVersion(root, race.id, 'paranoid');
  assert.deepEqual([choice.rival, choice.juryPick, choice.ruledOut], ['paranoid', 'minimalist', false]);
  assert.equal(chooseVersion(root, race.id, 'none').rival, null);
  assert.throws(() => chooseVersion(root, race.id, 'gambler'), /no version to choose/);

  const head = sh(root, 'rev-parse', 'HEAD');
  applyVersion(root, race.id, 'paranoid');
  assert.match(fs.readFileSync(path.join(root, 'src/price.js'), 'utf8'), /n > 0/);
  assert.deepEqual([...fs.readFileSync(path.join(root, 'logo.bin'))], [0, 255, 128, 10, 0], 'binary files survive');
  assert.equal(sh(root, 'rev-parse', 'HEAD'), head, 'nothing was committed');
  assert.equal(sh(root, 'diff', '--cached', '--name-only'), '');
});

test('applying never touches unfinished work and never half-applies', async (t) => {
  const { root, race } = await raced(t, { attack: false });
  write(root, 'package.json', '{"mine":true}');
  assert.throws(() => applyVersion(root, race.id, 'paranoid'), /uncommitted changes in files this would touch \(package\.json\)/);
  assert.equal(fs.readFileSync(path.join(root, 'package.json'), 'utf8'), '{"mine":true}');
  sh(root, 'commit', '-qam', 'moved on');
  assert.throws(() => applyVersion(root, race.id, 'paranoid'), /no longer fits cleanly/);
  assert.ok(!fs.existsSync(path.join(root, 'src/price.js')), 'all or nothing');
  assert.equal(sh(root, 'status', '--porcelain'), '');
});

test('a point both jurors made is said once', () => {
  const p = (side, cite, point) => ({ rival: 'x', side, cite, point });
  const merged = mergePoints([
    { points: [p('for', 'src/a.js:10', 'one'), p('for', 'src/a.js:11', 'two'), p('against', 'attack:minus', 'three')] },
    { points: [p('for', 'src/a.js:12', 'one again'), p('for', 'src/a.js:40', 'four'), p('for', 'attack:minus', 'five'), p('against', 'attack:minus', 'three again')] },
  ], 'x');
  assert.deepEqual(merged.map((m) => [m.point, Boolean(m.both)]), [['one', true], ['two', false], ['four', false], ['five', false], ['three', true]]);
});

test('only clear mentions of a version become names', () => {
  const race = { rivals: [{ id: 'm', name: 'The Minimalist' }, { id: 'c', name: "The User's Champion" }] };
  const say = (text) => named(text, { A: 'm', B: 'c' }, race);
  assert.equal(say('Version A is shorter than version B.'), "The Minimalist is shorter than the User's Champion.");
  assert.equal(say('Take versions A and B, or neither.'), "Take the Minimalist and the User's Champion, or neither.");
  assert.equal(say("version B's errors"), "the User's Champion's errors");
  for (const same of ['A plan B in C', 'version control', 'version 2', 'conversion A', 'version Beta']) assert.equal(say(same), same);
});
