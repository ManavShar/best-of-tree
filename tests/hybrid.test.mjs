import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { makeProject, write, sh, TRIO } from './helpers.mjs';
import { startRace, finishRace, chooseVersion, applyVersion, cleanRace, listRaces, measuredCost, saveMap, loadRace } from '../scripts/lib/race.mjs';
import { logNotes } from '../scripts/lib/notes.mjs';
import { startSabotage, verifySabotage, readVersions, arenaOf } from '../scripts/lib/sabotage.mjs';
import { startJury, readBench, reachVerdict } from '../scripts/lib/jury.mjs';
import { memoriesOf } from '../scripts/lib/memory.mjs';
import { judge } from '../scripts/lib/guard.mjs';
import { partsOf, parseParts, startHybrid, recheck, loadDuel } from '../scripts/lib/hybrid.mjs';
import { buildView, isOver } from '../scripts/lib/view.mjs';
import { makeShareable } from '../scripts/lib/share.mjs';
import { report } from '../scripts/lib/report.mjs';
import { stateAt, nowLine, statusOf, layout } from '../ui/model.js';
import { LAB } from '../scripts/lib/versions.mjs';
import { CLI } from '../scripts/lib/brief.mjs';

const CODE = {
  minimalist: 'export const price = (n) => n * 100;\n',
  paranoid: "export const price = (n) => {\n  if (!(n >= 0)) throw new Error('No');\n  return n * 100;\n};\n",
  speedrunner: 'export const price = (n) => Math.max(0, n) * 100;\nexport const label = (n) => `${price(n) / 100} dollars`;\n',
};
const PROBE = (n, bad) => `import { price } from '../src/price.js';\nlet p;\ntry { p = price(${n}); } catch { p = 'refused'; }\nconsole.log(${bad} ? \`BROKEN: it cost \${p}\` : \`HELD: \${p}\`);\n`;
const letterOf = (letters, id) => Object.keys(letters).find((l) => letters[l] === id);

function judgeAll(root, race, first, { rulings = {} } = {}) {
  startJury(root, race.id);
  for (const juror of ['juror-1', 'juror-2']) {
    const { letters, breaks } = readBench(race.folder)[juror];
    const ranking = [first, ...Object.values(letters).filter((id) => id !== first)].map((id) => letterOf(letters, id)).join(',');
    logNotes(root, race.id, juror, [
      ...Object.entries(breaks).map(([attack, versions]) => ({ type: 'ruling', attack, versions: versions.join(','), ruling: rulings[attack] || 'minor', why: 'x' })),
      ...Object.keys(letters).map((version) => ({ type: 'point', version, side: 'for', point: `Good in ${version}`, cite: 'src/price.js:1' })),
      { type: 'verdict', ranking, margin: 'clear', why: 'good' },
    ]);
  }
  return reachVerdict(root, race.id);
}
async function attacked(root, race, attacks) {
  await startSabotage(root, race.id);
  for (const [name, code] of Object.entries(attacks)) for (const letter of Object.keys(readVersions(race.folder).letters)) write(arenaOf(race.folder, letter), `${LAB}/${name}.mjs`, code);
  logNotes(root, race.id, 'saboteur', Object.keys(attacks).map((name) => ({ type: 'attack', name, title: `Try ${name}`, expected: 'no nonsense', because: 'money', severity: 'serious', kind: 'negative' })));
  return verifySabotage(root, race.id);
}
// A finished race. The Minimalist wins with one weak spot, which both others solved.
async function raced(t, options = {}) {
  const root = makeProject(t);
  const race = await startRace({ cwd: root, task: 'price things', rivals: TRIO });
  for (const { id, tree } of race.rivals) {
    write(tree, 'src/price.js', CODE[id]);
    logNotes(root, race.id, id, [{ type: 'decision', question: 'What about minus?', choice: id, why: 'x' }]);
  }
  await finishRace(root, race.id);
  await attacked(root, race, { 'minus-one': PROBE(-1, 'p < 0'), 'just-two': PROBE(2, 'p !== 200') });
  judgeAll(root, race, 'minimalist', options);
  return { root, race };
}
const FIX = 'fix | minus-one | paranoid | Refuse prices below zero';
const grow = (root, race, parts = FIX, more = {}) => startHybrid(root, race.id, 'minimalist', { parts, ...more });
const treeOf = (root, race) => loadDuel(root, race.id).rivals.find((r) => r.id === 'hybrid').tree;
const done = (root, race, part = 1, did = 'taken') => logNotes(root, `${race.id}-duel`, 'hybrid', [{ type: 'part', part, did, how: 'one check', file: 'src/price.js:1' }]);

test('parts come from the evidence and nowhere else', async (t) => {
  const { root, race } = await raced(t);
  const parts = partsOf(root, race.id);
  assert.equal(parts.base, 'minimalist');
  assert.equal(parts.worthOffering, true);
  assert.deepEqual(parts.fixes.map((f) => [f.attack, f.ruling, f.solvedBy.map((s) => s.rival).sort()]), [['minus-one', 'minor', ['paranoid', 'speedrunner']]]);
  assert.ok(parts.jurorsLiked.length && parts.jurorsLiked.every((p) => p.rival !== 'minimalist'));
  assert.equal(partsOf(root, race.id, 'paranoid').worthOffering, false, 'the Paranoid had no weak spot');
  for (const [text, why] of [
    ['', /at least one part/], ['fix | minus-one', /should look like/], ['steal | x', /should look like/], ['idea | nobody | x', /no other version/], ['idea | minimalist | x', /no other version/],
    ['fix | just-two | paranoid | x', /didn't get into/], ['fix | made-up | paranoid | x', /didn't get into/], [Array(5).fill('own | x').join('\n'), /4 parts at most/],
  ]) assert.throws(() => grow(root, race, text), why, text);
  assert.equal(loadDuel(root, race.id), null, 'a refused one leaves nothing behind');
  assert.equal(parseParts('own | a\u202eb `c`')[0].text, 'a b `c`');
});

test('a break the jury threw out is no reason for a hybrid', async (t) => {
  const { root, race } = await raced(t, { rulings: { 'minus-one': 'dismissed' } });
  assert.equal(partsOf(root, race.id).worthOffering, false);
  assert.throws(() => grow(root, race), /didn't get into/);
});

test('from the parts to the duel, and into your files', async (t) => {
  const { root, race } = await raced(t);
  const made = grow(root, race);
  const brief = fs.readFileSync(made.brief, 'utf8');
  assert.match(brief, /^# You are The Minimalist/);
  assert.match(brief, /From the Paranoid:\*\* Refuse prices below zero[\s\S]*"Try minus-one"[\s\S]*What yours did: it cost -100[\s\S]*What theirs did: refused/);
  const tree = treeOf(root, race);
  assert.equal(fs.readFileSync(path.join(tree, 'src/price.js'), 'utf8'), CODE.minimalist, 'it starts from the winner');

  // Nothing done yet, so it's sent back once with the facts.
  const first = await recheck(root, made.race);
  assert.deepEqual([first.stillOpen, first.closed, first.tests], [['Try minus-one'], [], 'passed']);
  assert.match(first.sendBack, /Part 1 doesn't work yet[\s\S]*haven't said what became of part 1/);
  assert.throws(() => logNotes(root, made.race, 'hybrid', [{ type: 'part', part: 2, did: 'taken', how: 'x' }]), /must be one of 1/);
  assert.throws(() => logNotes(root, made.race, 'minimalist', [{ type: 'say', text: 'x' }]), /Only the hybrid/);
  write(tree, 'src/price.js', "export const price = (n) => (n < 0 ? 0 : n * 100);\n");
  assert.match(done(root, race).at(-1), /Every part is reported/);
  const cli = (...args) => spawnSync('node', [CLI, ...args], { cwd: root, encoding: 'utf8' });
  assert.match(cli('finish', made.race).stderr, /changed since it was checked/);
  const second = await recheck(root, made.race);
  assert.deepEqual([second.closed, second.stillOpen, second.newlyBroken, second.sendBack], [['Try minus-one'], [], [], null]);
  assert.equal(cli('finish', made.race).status, 0);

  const duel = loadDuel(root, race.id);
  const { attacks } = await attacked(root, duel, { 'half-a-cent': PROBE(0.005, 'p !== 0.5') });
  assert.deepEqual(attacks.map((a) => [a.name, a.again || false, a.results.minimalist.outcome, a.results.hybrid.outcome]), [['half-a-cent', false, 'held', 'held'], ['minus-one', true, 'broke', 'held'], ['just-two', true, 'held', 'held']]);
  const verdict = judgeAll(root, duel, 'hybrid');
  assert.equal(verdict.recommended.id, 'hybrid');
  for (const name of ['saboteur', 'juror-1', 'juror-2']) {
    const text = fs.readFileSync(path.join(duel.folder, 'briefs', `${name}.md`), 'utf8');
    assert.doesNotMatch(text, /hybrid|graft|minimalist|paranoid|built on|part \d/i, `${name} isn't told`);
    assert.match(text, /You aren't told where they come from/);
  }
  assert.match(fs.readFileSync(path.join(duel.folder, 'briefs/saboteur.md'), 'utf8'), /Already tried[\s\S]*`minus-one`: Try minus-one/);

  assert.deepEqual(chooseVersion(root, race.id, 'hybrid').grewFrom, 'minimalist');
  assert.equal(sh(root, 'status', '--porcelain'), '', 'nothing is touched until you say so');
  applyVersion(root, race.id, 'hybrid');
  assert.match(fs.readFileSync(path.join(root, 'src/price.js'), 'utf8'), /n < 0 \? 0/);
  assert.deepEqual(listRaces(root), [race.id], 'a duel is not a race of its own');
  cleanRace(root, race.id, { deleteBranches: true });
  assert.equal(sh(root, 'branch', '--list', 'bestoftree/*'), '');
  assert.equal(sh(root, 'worktree', 'list').split('\n').length, 1);
});

test('a hybrid that breaks something is told so, and one that can’t be checked isn’t called fixed', async (t) => {
  const { root, race } = await raced(t);
  const made = grow(root, race);
  const tree = treeOf(root, race);
  write(tree, 'src/price.js', 'export const price = (n) => (n < 0 ? 0 : n * 101);\n');
  done(root, race);
  const first = await recheck(root, made.race);
  assert.deepEqual([first.closed, first.newlyBroken], [['Try minus-one'], ['Try just-two']]);
  assert.match(first.sendBack, /Your old version held against "Try just-two"/);
  write(tree, 'src/price.js', 'export const cost = (n) => (n < 0 ? 0 : n * 100);\n');
  const second = await recheck(root, made.race);
  assert.deepEqual([second.closed, second.couldNotBeChecked], [[], ['Try minus-one', 'Try just-two']]);
  assert.equal(second.sendBack, null, 'it gets one chance, not many');
});

test('a hybrid can lose, and then the original is still there', async (t) => {
  const { root, race } = await raced(t);
  const made = grow(root, race, `${FIX}\nidea | speedrunner | A label for prices`);
  write(treeOf(root, race), 'src/price.js', "export const price = (n) => (n < 0 ? 0 : n * 100);\n");
  done(root, race);
  done(root, race, 2, 'left out');
  await recheck(root, made.race);
  await finishRace(root, made.race);
  const duel = loadDuel(root, race.id);
  await attacked(root, duel, { 'ten-times': PROBE(10, 'p !== 1000') });
  assert.equal(judgeAll(root, duel, 'minimalist').recommended.id, 'minimalist');
  assert.equal(chooseVersion(root, race.id, 'minimalist').rival, 'minimalist');
  assert.throws(() => grow(root, race), /has a hybrid already/);
  assert.throws(() => startHybrid(root, made.race, 'minimalist', { parts: FIX }), /can’t grow from a hybrid/);
});

test('the builder may read what it was lent, and change only its own', async (t) => {
  const { root, race } = await raced(t);
  const made = grow(root, race, 'idea | speedrunner | A label for prices');
  const { folder } = loadDuel(root, race.id);
  const ask = (tool_name, tool_input, agent_id = 'b1') => judge({ agent_type: 'best-of-tree:rival', agent_id, cwd: root, tool_name, tool_input })?.decision;
  assert.notEqual(ask('Read', { file_path: made.brief }), 'deny');
  const lent = path.join(folder, 'lent/speedrunner/src/price.js');
  assert.notEqual(ask('Read', { file_path: lent }), 'deny');
  assert.notEqual(ask('Read', { file_path: path.join(folder, 'lent/speedrunner.diff') }), 'deny');
  assert.equal(ask('Edit', { file_path: lent }), 'deny');
  assert.equal(ask('Write', { file_path: path.join(treeOf(root, race), 'src/price.js') }), 'allow');
  assert.equal(ask('Read', { file_path: race.rivals[1].tree }), 'deny', 'not the versions it got nothing from');
  assert.equal(ask('Read', { file_path: path.join(folder, 'race.json') }), 'deny');
  assert.equal(ask('Bash', { command: `cd "${treeOf(root, race)}" && cat ../../lent/speedrunner/src/price.js` }), 'deny');
});

test('memories, costs and earlier races take a hybrid for what it is', async (t) => {
  const { root, race } = await raced(t);
  const cost = measuredCost(root);
  const made = grow(root, race);
  write(treeOf(root, race), 'src/price.js', "export const price = (n) => (n < 0 ? 0 : n * 100);\n");
  done(root, race);
  await recheck(root, made.race);
  await finishRace(root, made.race);
  const duel = loadDuel(root, race.id);
  await attacked(root, duel, { 'as-text': PROBE("'3'", "typeof p === 'number'") });
  judgeAll(root, duel, 'hybrid');
  const found = memoriesOf(root);
  assert.deepEqual(found.map((m) => [m.id, m.broken]), [['minimalist:negative', 2]], 'the old break once, the new one once, and both are the builder’s');
  assert.deepEqual(measuredCost(root), cost);
});

test('the page follows a hybrid from the graft to the verdict, and replays keep it clean', async (t) => {
  const { root, race } = await raced(t);
  saveMap(root, race.id, [{ question: 'What about minus?', result: 'split', cells: Object.fromEntries(TRIO.map((id) => [id, { decision: `${id}#1`, label: id }])) }]);
  const made = grow(root, race, `${FIX}\nown | Look in ${root}/src/price.js for private@example.com`);
  const tree = treeOf(root, race);
  write(tree, 'src/price.js', "export const price = (n) => (n < 0 ? 0 : n * 100);\n");
  done(root, race);
  done(root, race, 2, 'left out');
  logNotes(root, made.race, 'hybrid', [{ type: 'say', text: 'Fine. One check. The Paranoid may have this one.' }]);
  await recheck(root, made.race);
  await finishRace(root, made.race);
  const duel = loadDuel(root, race.id);
  await attacked(root, duel, { 'as-text': PROBE("'3'", "typeof p === 'number'") });
  judgeAll(root, duel, 'hybrid');
  assert.equal(isOver(buildView(root, race.id)), false, 'nobody has chosen yet');
  chooseVersion(root, race.id, 'hybrid');

  const view = buildView(root, race.id);
  assert.equal(isOver(view), true);
  const after = (type, nth = 0) => stateAt(view, view.events.map((e, i) => (e.type === type ? i + 1 : 0)).filter(Boolean).at(nth));
  assert.equal(after('map').graft, null, 'nothing about it before it starts');
  const [first, checked, judged, chosen] = [after('graft'), after('graft-checked'), after('graft-verdict'), after('choice')];
  assert.equal(nowLine(view, first), 'The Minimalist is building a hybrid.');
  assert.equal(first.graft.closed.length, 0);
  assert.deepEqual([checked.graft.closed.map((a) => a.title), statusOf(checked.graft.rival, checked)[0]], [['Try minus-one'], 'Facing the original']);
  assert.match(nowLine(view, after('graft-struck')), /new attacks have been run on both/);
  assert.equal(nowLine(view, judged), 'The hybrid beat the original.');
  assert.deepEqual([statusOf(judged.graft.rival, judged)[0], statusOf(judged.rivals[0], judged)[0]], ['Won the duel', 'Beaten by the hybrid']);
  assert.equal(nowLine(view, chosen), 'You chose the hybrid.');
  assert.equal(judged.rivals.length, 3, 'it never becomes a fourth rival');
  for (const up of [true, false]) {
    const scene = layout(judged, { width: 1300, height: 600, up });
    const node = scene.nodes.find((n) => n.kind === 'graft');
    assert.deepEqual(node.givers.map((g) => [g.id, g.in, g.out]), [['paranoid', 1, 0], ['you', 0, 1]]);
    assert.equal(scene.strands.length, 4);
    assert.ok(scene.nodes.every((n) => n.kind === 'graft' || !n.rivals.includes('hybrid')), 'decisions stay with the rivals who made them');
    const [parent, hybrid] = ['minimalist', 'hybrid'].map((id) => scene.strands.find((s) => s.id === id));
    assert.ok(Math.hypot(parent.tip.x - hybrid.tip.x, parent.tip.y - hybrid.tip.y) > 60, 'and it ends on a branch of its own');
  }

  const { data, weaknesses } = makeShareable(root, race.id);
  const text = JSON.stringify(data);
  for (const secret of [root, 'private@example.com', 'price.js', '"minus-one"', '"as-text"', '-duel', 'bestoftree/']) assert.ok(!text.includes(secret), secret);
  assert.deepEqual([data.graft.verdict.winner, data.maker.kept, data.graft.parts.map((p) => p.from)], ['hybrid', 'hybrid', ['paranoid', undefined]]);
  assert.deepEqual([weaknesses.rival, weaknesses.titles], ['The Hybrid', ['Try as-text']], 'only what is still open');
  const words = report(root, race.id);
  assert.match(words, /THE HYBRID[\s\S]*Taken: one check[\s\S]*Left out: one check[\s\S]*Weak spots that are closed:\n  - Try minus-one[\s\S]*THE DUEL[\s\S]*THE JURY RECOMMENDS: THE HYBRID/);
});

test('a quick hybrid says that nobody judged it', async (t) => {
  const { root, race } = await raced(t);
  const made = grow(root, race, FIX, { quick: true });
  write(treeOf(root, race), 'src/price.js', "export const price = (n) => (n < 0 ? 0 : n * 100);\n");
  done(root, race);
  await recheck(root, made.race);
  await finishRace(root, made.race);
  const view = buildView(root, race.id);
  const state = stateAt(view, view.events.length);
  assert.equal(state.graft.rival.quick, true);
  assert.match(report(root, race.id), /quick hybrid: no new attacks and no jury/);
  assert.equal(chooseVersion(root, race.id, 'hybrid').rival, 'hybrid');
});
