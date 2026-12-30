import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { makeProject, write, TRIO } from './helpers.mjs';
import { startRace, finishRace, readEvents } from '../scripts/lib/race.mjs';
import { logNotes } from '../scripts/lib/notes.mjs';
import { startSabotage, verifySabotage } from '../scripts/lib/sabotage.mjs';
import { startJury, readBench } from '../scripts/lib/jury.mjs';
import { openBets, placeBet, closeBets, recordOf, readBet } from '../scripts/lib/bets.mjs';
import { buildView } from '../scripts/lib/view.mjs';
import { savePage } from '../scripts/lib/watch.mjs';
import { report } from '../scripts/lib/report.mjs';
import { CLI } from '../scripts/lib/brief.mjs';
import { outcomeOf, stateAt, nowLine } from '../ui/model.js';

let clock = Date.parse('2030-01-01T00:00:00Z');
async function raced(root, task = 'price an order') {
  clock += 60_000;
  const race = await startRace({ cwd: root, task, rivals: TRIO, test: '', now: new Date(clock) });
  for (const id of TRIO) {
    write(race.rivals.find((r) => r.id === id).tree, 'src/price.js', `export const by = '${id}';\n`);
    logNotes(root, race.id, id, [{ type: 'decision', question: 'How?', choice: `the ${id} way`, why: 'x' }]);
  }
  await finishRace(root, race.id);
  return race;
}
const cli = (root, ...args) => spawnSync('node', [CLI, ...args], { cwd: root, encoding: 'utf8' });
// Lets both jurors rank, best first, and reaches the verdict the way a race does.
function judge(root, race, first, second = first) {
  startJury(root, race.id);
  [['juror-1', first], ['juror-2', second]].forEach(([juror, top]) => {
    const { letters } = readBench(race.folder)[juror];
    const ranking = [top, ...TRIO.filter((id) => id !== top)].map((id) => Object.keys(letters).find((l) => letters[l] === id)).join(',');
    logNotes(root, race.id, juror, [{ type: 'verdict', ranking, margin: 'clear', why: 'good' }]);
  });
  const run = cli(root, 'verdict', race.id);
  assert.equal(run.status, 0, run.stderr);
  return JSON.parse(run.stdout);
}

test('a bet is won, lost or left open, and never decided unfairly', () => {
  const verdict = (more) => ({ recommended: null, split: [], ruledOut: [], ...more });
  assert.equal(outcomeOf(verdict({ recommended: { id: 'a' } }), 'a'), 'won');
  assert.equal(outcomeOf(verdict({ recommended: { id: 'b' } }), 'a'), 'lost');
  assert.equal(outcomeOf(verdict({ split: ['a', 'b'] }), 'a'), 'open', 'one juror agreed with you');
  assert.equal(outcomeOf(verdict({ split: ['b', 'c'] }), 'a'), 'lost');
  assert.equal(outcomeOf(verdict({ ruledOut: [{ id: 'a' }] }), 'a'), 'lost');
  assert.equal(outcomeOf(verdict({}), 'a'), 'open');
});

test('betting gives facts, takes one bet, and settles it at the verdict', async (t) => {
  const root = makeProject(t);
  const race = await raced(root);
  assert.throws(() => placeBet(root, race.id, 'paranoid'), /has not been opened/);
  const table = openBets(root, race.id);
  assert.equal(table.rivals.length, 3);
  assert.deepEqual(table.rivals[1].decisions, ['How? the paranoid way']);
  assert.match(table.rivals[1].juriesHere, /first time/);
  assert.throws(() => placeBet(root, race.id, 'gambler'), /no version to bet on/);
  assert.throws(() => placeBet(root, race.id, 'paranoid', 'money'), /must be one of sturdy/);
  placeBet(root, race.id, 'paranoid', 'sturdy');
  assert.throws(() => placeBet(root, race.id, 'minimalist'), /it stands/);
  const { yourBet } = judge(root, race, 'paranoid');
  assert.deepEqual([yourBet.outcome, yourBet.record.streak, yourBet.record.of], ['won', 1, 1]);
  assert.match(report(root, race.id), /YOUR BET\n\nThe Paranoid \("It will hold up best"\)\. You called it\.\nYour record here: 1 of 1\./);
});

test('streaks and reasons add up over several races', async (t) => {
  const root = makeProject(t);
  const play = async (backed, why, first, second) => {
    const race = await raced(root);
    openBets(root, race.id);
    placeBet(root, race.id, backed, why);
    judge(root, race, first, second);
    return race;
  };
  await play('paranoid', 'sturdy', 'paranoid');
  await play('minimalist', 'simple', 'paranoid');
  await play('paranoid', 'sturdy', 'paranoid');
  await play('minimalist', 'simple', 'minimalist', 'paranoid');
  await play('none', undefined, 'minimalist');
  const last = await play('speedrunner', 'simple', 'speedrunner');
  const record = recordOf(root);
  assert.deepEqual([record.won, record.of, record.streak, record.best], [3, 4, 2, 2], 'a split or skipped race does not break a streak');
  assert.deepEqual(record.byReason, { sturdy: { won: 2, of: 2 }, simple: { won: 1, of: 2 } });
  assert.equal(record.bets.length, 5);
  const next = await raced(root, 'something else');
  assert.match(openBets(root, next.id).rivals[1].juriesHere, /picked in 3 of 6/);
  const saved = fs.readFileSync(savePage(root, last.id), 'utf8');
  assert.ok(!JSON.parse(/id="data">([\s\S]*?)<\/script>/.exec(saved)[1]).view.record.bets.length, 'a saved page keeps other races to itself');
});

test('nobody can bet once the answer is out', async (t) => {
  const root = makeProject(t);
  const race = await raced(root);
  openBets(root, race.id);
  await startSabotage(root, race.id);
  await verifySabotage(root, race.id);
  assert.throws(() => placeBet(root, race.id, 'paranoid'), /too late/);
  assert.throws(() => openBets(root, race.id), /too late/);
});

test('a race goes on without somebody who never answers', async (t) => {
  const root = makeProject(t);
  const race = await raced(root);
  openBets(root, race.id);
  const { yourBet } = judge(root, race, 'paranoid');
  assert.equal(yourBet, null);
  assert.deepEqual(readBet(race.folder), { rival: null, why: null });
  assert.equal(recordOf(root).bets.length, 0);
  const other = await raced(root);
  closeBets(root, other.id);
  assert.equal(readBet(other.folder), null, 'and a race without betting has none');
});

test('the page shows the betting, but no jokes that give the answer away', async (t) => {
  const root = makeProject(t);
  const race = await raced(root);
  await startSabotage(root, race.id);
  openBets(root, race.id);
  logNotes(root, race.id, 'saboteur', [{ type: 'say', text: 'Version B gave me a free mug.' }]);
  let view = buildView(root, race.id);
  let state = stateAt(view, view.events.length);
  assert.equal(state.betting, true);
  assert.equal(nowLine(view, state), 'Who will the jury pick?');
  assert.doesNotMatch(JSON.stringify(view), /free mug/);
  placeBet(root, race.id, 'minimalist', 'gut');
  await verifySabotage(root, race.id);
  view = buildView(root, race.id);
  state = stateAt(view, view.events.length);
  assert.deepEqual([state.betting, state.bet.rival, state.bet.outcome], [false, 'minimalist', null]);
  assert.match(JSON.stringify(view), /free mug/, 'it is told once the results are in');
  assert.ok(readEvents(race.folder).some((e) => e.type === 'bet'));
  assert.ok(fs.existsSync(path.join(race.folder, 'bet.json')));
});
