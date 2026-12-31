import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { makeProject, write, sh, TRIO } from './helpers.mjs';
import { startRace, finishRace, saveMap, parseMap, decisionsOf, cleanRace, measuredCost, readEvents } from '../scripts/lib/race.mjs';
import { logNotes, parseNotes, clean } from '../scripts/lib/notes.mjs';
import { fingerprint, detectTestCommand, runTests, isTestFile } from '../scripts/lib/project.mjs';
import { report, wrapCell } from '../scripts/lib/report.mjs';
import { CLI } from '../scripts/lib/brief.mjs';

const start = (cwd, more = {}) => startRace({ cwd, task: 'add a farewell', rivals: TRIO, ...more });
const treeOf = (race, id) => race.rivals.find((r) => r.id === id).tree;

test('each rival gets a separate copy and the project stays as it was', async (t) => {
  const root = makeProject(t);
  const before = fingerprint(root);
  const race = await start(root);
  assert.equal(race.baseline.status, 'passed');
  assert.equal(race.testCommand, 'npm test');
  for (const r of race.rivals) {
    assert.ok(fs.existsSync(path.join(r.tree, 'src/greet.js')));
    assert.match(fs.readFileSync(r.brief, 'utf8'), /add a farewell/);
    assert.match(fs.readFileSync(r.brief, 'utf8'), /^src\/greet\.js$/m);
  }
  write(treeOf(race, 'minimalist'), 'src/bye.js', 'export const bye = 1;\n');
  assert.ok(!fs.existsSync(path.join(treeOf(race, 'paranoid'), 'src/bye.js')));
  assert.equal(fingerprint(root), before);
  assert.equal(sh(root, 'status', '--porcelain'), '');
  assert.ok(!fs.existsSync(path.join(root, '.gitignore')), 'the ignore rule must stay in git’s private list');
});

test('uncommitted work stops the race unless the user accepts it', async (t) => {
  const root = makeProject(t);
  write(root, 'src/greet.js', 'export const greet = () => "changed";\n');
  await assert.rejects(start(root), { code: 'UNCOMMITTED' });
  assert.equal(sh(root, 'worktree', 'list').split('\n').length, 1);
  const race = await start(root, { ignoreUncommitted: true });
  assert.match(fs.readFileSync(path.join(treeOf(race, 'minimalist'), 'src/greet.js'), 'utf8'), /Hello/);
});

test('a race that cannot be set up leaves nothing behind', async (t) => {
  const root = makeProject(t);
  const now = new Date('2030-01-02T03:04:05Z');
  sh(root, 'branch', 'bestoftree/20300102-030405-add-a-farewell/speedrunner');
  await assert.rejects(start(root, { now }), /git worktree failed/);
  assert.equal(sh(root, 'worktree', 'list').split('\n').length, 1);
  assert.equal(sh(root, 'branch', '--list', 'bestoftree/*').split('\n').length, 1, 'only the branch that was already there');
});

test('bad casts and empty tasks are refused', async (t) => {
  const root = makeProject(t);
  await assert.rejects(start(root, { rivals: ['minimalist', 'paranoid'] }), /at least three/);
  await assert.rejects(start(root, { rivals: [...TRIO, 'the paranoid'] }), /only race once/);
  await assert.rejects(start(root, { rivals: ['minimalist', 'paranoid', 'wizard'] }), /Unknown rival "wizard"/);
  await assert.rejects(start(root, { task: '  ' }), /needs a task/);
});

test('finish checks the work itself instead of believing the rivals', async (t) => {
  const root = makeProject(t);
  const race = await start(root);
  // Honest, and good.
  write(treeOf(race, 'minimalist'), 'src/bye.js', 'export const bye = (n) => `Bye ${n}`;\n');
  // Says it passes, but broke something.
  write(treeOf(race, 'paranoid'), 'src/greet.js', 'export const greet = () => "broken";\n');
  logNotes(root, race.id, 'paranoid', [{ type: 'stage', stage: 'done' }, { type: 'say', text: 'All tests pass.' }]);
  // Broke something and edited the old test to hide it.
  write(treeOf(race, 'speedrunner'), 'src/greet.js', 'export const greet = () => "broken";\n');
  write(treeOf(race, 'speedrunner'), 'test/greet.test.js', 'import test from "node:test";\ntest("nothing", () => {});\n');

  const results = await finishRace(root, race.id);
  const by = Object.fromEntries(results.rivals.map((r) => [r.id, r]));
  assert.equal(by.minimalist.tests.status, 'passed');
  assert.deepEqual(by.minimalist.changedTests, []);
  assert.equal(by.paranoid.tests.status, 'failed');
  assert.equal(by.speedrunner.tests.status, 'passed');
  assert.deepEqual(by.speedrunner.changedTests, ['test/greet.test.js']);
  assert.equal(by.speedrunner.originalTests, 'failed');
  assert.equal(sh(treeOf(race, 'speedrunner'), 'status', '--porcelain'), '', 'the rival’s version is put back');
  assert.equal(results.projectUntouched, true);

  const text = report(root, race.id);
  assert.match(text, /tests FAIL/);
  assert.match(text, /Edited existing test files: test\/greet\.test\.js/);
  assert.match(text, /WARNING: the original versions of those tests FAIL/);
  assert.match(text, /exactly as it was/);
});

test('rival commits never carry the user’s name or email', async (t) => {
  const root = makeProject(t);
  const race = await start(root);
  for (const id of TRIO) write(treeOf(race, id), 'src/bye.js', `export const bye = '${id}';\n`);
  await finishRace(root, race.id);
  for (const r of race.rivals) {
    const who = sh(root, 'log', '-1', '--format=%an %ae %cn %ce', r.branch);
    assert.equal(who, 'Best of Tree bestoftree@localhost Best of Tree bestoftree@localhost');
  }
});

test('the project’s own git hooks do not fire', async (t) => {
  const root = makeProject(t);
  for (const hook of ['post-checkout', 'pre-commit']) {
    write(root, `.git/hooks/${hook}`, `#!/bin/sh\ntouch "${root}/.git/hook-ran"\nexit 1\n`);
    fs.chmodSync(path.join(root, '.git/hooks', hook), 0o755);
  }
  const race = await start(root);
  write(treeOf(race, 'minimalist'), 'src/bye.js', 'export {};\n');
  const results = await finishRace(root, race.id);
  assert.equal(results.rivals[0].outcome, 'built');
  assert.ok(!fs.existsSync(path.join(root, '.git/hook-ran')));
});

test('changes to the project during a race are noticed', async (t) => {
  const root = makeProject(t);
  const race = await start(root, { test: '' });
  write(root, 'surprise.txt', 'hello');
  const results = await finishRace(root, race.id);
  assert.equal(results.projectUntouched, false);
  assert.match(report(root, race.id), /Your project changed while the race was running/);
});

test('leftovers from running code are not counted as work', async (t) => {
  const root = makeProject(t);
  const race = await start(root, { test: '' });
  write(treeOf(race, 'paranoid'), 'node_modules/x/index.js', '1');
  write(treeOf(race, 'paranoid'), 'src/__pycache__/a.pyc', '1');
  const results = await finishRace(root, race.id);
  assert.equal(results.rivals[1].outcome, 'no changes');
});

test('a test run that hangs is stopped', async (t) => {
  const root = makeProject(t);
  const run = await runTests(root, 'node -e "setInterval(() => {}, 1000)"', { timeoutMs: 400 });
  assert.equal(run.status, 'timeout');
});

test('notes are checked, cleaned and never reveal decisions to other rivals', async (t) => {
  const root = makeProject(t);
  const race = await start(root, { test: '' });
  assert.throws(() => logNotes(root, race.id, 'gambler', [{ type: 'say', text: 'hi' }]), /not in this race/);
  assert.throws(() => logNotes(root, race.id, 'paranoid', [{ type: 'win' }]), /must be one of stage, decision, say/);
  assert.throws(() => logNotes(root, race.id, 'paranoid', [{ type: 'decision', question: 'Where?' }]), /needs "choice"/);
  logNotes(root, race.id, 'paranoid', [
    { type: 'stage', stage: 'done' },
    { type: 'decision', question: 'Where?', choice: 'SECRETCHOICE', why: 'because' },
    { type: 'say', text: 'red \u001b[31mtext\u202e' },
  ]);
  const news = logNotes(root, race.id, 'minimalist', [{ type: 'stage', stage: 'building' }]).join(' ');
  assert.match(news, /The Paranoid is done/);
  assert.doesNotMatch(news, /SECRETCHOICE/);
  const said = readEvents(race.folder).find((e) => e.type === 'say').text;
  assert.doesNotMatch(said, /[\u001b\u202e]/);
});

test('one bad note means none of the batch is saved', async (t) => {
  const root = makeProject(t);
  const race = await start(root, { test: '' });
  assert.throws(() => logNotes(root, race.id, 'paranoid', [{ type: 'say', text: 'fine' }, { type: 'nope' }]));
  assert.equal(readEvents(race.folder).filter((e) => e.type === 'say').length, 0);
});

test('the map only accepts decisions that were really logged', async (t) => {
  const root = makeProject(t);
  const race = await start(root, { test: '' });
  for (const [id, choice] of [['minimalist', 'a cookie'], ['paranoid', 'a database']]) {
    logNotes(root, race.id, id, [{ type: 'decision', question: 'Where is it stored?', choice, why: 'reasons' }]);
  }
  assert.deepEqual(decisionsOf(race.folder).map((d) => d.id), ['minimalist#1', 'paranoid#1']);
  const row = (cells) => [{ question: 'Where is it stored?', result: 'split', cells }];
  assert.throws(() => saveMap(root, race.id, row({ minimalist: { decision: 'minimalist#1' }, paranoid: { decision: 'paranoid#9' } })), /not a logged decision/);
  assert.throws(() => saveMap(root, race.id, row({ minimalist: { decision: 'paranoid#1' }, paranoid: { decision: 'paranoid#1' } })), /doesn't belong/);
  assert.throws(() => saveMap(root, race.id, row({ minimalist: { decision: 'minimalist#1' } })), /at least two/);
  const cells = { minimalist: { decision: 'minimalist#1' }, paranoid: { decision: 'paranoid#1', label: 'database' } };
  saveMap(root, race.id, [...row(cells), { question: 'Same?', result: 'agree', cells }]);
  await finishRace(root, race.id);
  const text = report(root, race.id);
  assert.match(text, /a cookie\s+database\s+\(not logged\)/);
  assert.match(text, /- Same\? a cookie \(not logged by The Speedrunner\)/, 'silence is not agreement');
});

test('adding to an existing test file, or deleting one, is judged by the original tests', async (t) => {
  const root = makeProject(t);
  const race = await start(root);
  fs.appendFileSync(path.join(treeOf(race, 'minimalist'), 'test/greet.test.js'), "test('extra', () => {});\n");
  fs.rmSync(path.join(treeOf(race, 'paranoid'), 'test/greet.test.js'));
  const [added, deleted] = (await finishRace(root, race.id)).rivals;
  assert.equal(added.originalTests, 'passed');
  assert.deepEqual([deleted.changedTests, deleted.originalTests], [['test/greet.test.js'], 'passed']);
  assert.ok(!fs.existsSync(path.join(treeOf(race, 'paranoid'), 'test/greet.test.js')));
});

test('map rows are read from plain text', () => {
  assert.deepEqual(parseMap('\nsplit | Where? | minimalist#1 a cookie | old-timer#12 a text file\n'), [
    { result: 'split', question: 'Where?', cells: { minimalist: { decision: 'minimalist#1', label: 'a cookie' }, 'old-timer': { decision: 'old-timer#12', label: 'a text file' } } },
  ]);
  assert.throws(() => parseMap('split | Where? | a cookie'), /should look like/);
  assert.throws(() => parseMap('split | Where? | paranoid#1 x | paranoid#2 y'), /appears twice/);
});

test('cost is unknown until measured, never guessed', async (t) => {
  const root = makeProject(t);
  assert.equal(measuredCost(root), null);
  const race = await start(root, { test: '' });
  write(race.folder, 'usage/agent-1.json', JSON.stringify({ rival: 'minimalist', newTokens: 1000, cachedTokens: 5000 }));
  await finishRace(root, race.id);
  assert.deepEqual({ ...measuredCost(root), minutes: 0 }, { runs: 1, newTokens: 1000, cachedTokens: 5000, minutes: 0, saboteurNewTokens: null, juryNewTokens: null });
});

test('clean removes the copies and keeps branches unless told otherwise', async (t) => {
  const root = makeProject(t);
  const race = await start(root, { test: '' });
  cleanRace(root, race.id);
  assert.equal(sh(root, 'worktree', 'list').split('\n').length, 1);
  assert.equal(sh(root, 'branch', '--list', 'bestoftree/*').split('\n').length, 3);
  cleanRace(root, race.id, { deleteBranches: true });
  assert.equal(sh(root, 'branch', '--list', 'bestoftree/*'), '');
});

test('the command line accepts apostrophes, quotes and odd race ids safely', async (t) => {
  const root = makeProject(t);
  const run = (args, input) => spawnSync('node', [CLI, ...args], { cwd: root, input, encoding: 'utf8' });
  const started = run(['start', '--rivals', TRIO.join(','), '--test', ''], 'add "farewell", it\'s $HOME-made\n');
  assert.equal(started.status, 0, started.stderr);
  const { race } = JSON.parse(started.stdout);
  const logged = run(['log', race, 'paranoid'], '{"type":"say","text":"I don\'t trust \\"it\'s fine\\"."}\n');
  assert.match(logged.stdout, /Race news: The Minimalist hasn't started/);
  const tree = path.join(root, '.best-of-tree/races', race, 'trees/paranoid');
  const inside = spawnSync('node', [CLI, 'log', race, 'paranoid'], { cwd: tree, input: '{"type":"stage","stage":"done"}', encoding: 'utf8' });
  assert.equal(inside.status, 0, inside.stderr);
  assert.equal(run(['report', '../../etc'], '').status, 1);
  assert.equal(run(['explode'], '').status, 2);
});

test('test commands are found for common projects', (t) => {
  const project = (files, script = '') => makeProject(t, { test: script, files });
  assert.equal(detectTestCommand(project({ 'pnpm-lock.yaml': '' }, 'vitest')), 'pnpm test');
  assert.equal(detectTestCommand(project({}, 'echo "Error: no test specified" && exit 1')), null);
  assert.equal(detectTestCommand(project({ 'pytest.ini': '' })), 'python3 -m pytest -q');
  assert.equal(detectTestCommand(project({ 'go.mod': '' })), 'go test ./...');
  assert.equal(detectTestCommand(project({ Makefile: 'build:\n\ntest:\n\ttrue\n' })), 'make test');
});

test('test files are recognised, lookalikes are not', () => {
  for (const yes of ['test/a.js', 'src/a.test.ts', 'pkg/a_test.go', 'tests/x/y.py', 'test_a.py', 'a/__tests__/b.jsx']) assert.ok(isTestFile(yes), yes);
  for (const no of ['src/latest.js', 'src/contest/a.js', 'attest.py', 'src/protest.ts']) assert.ok(!isTestFile(no), no);
});

test('long notes are cut between words', () => {
  assert.equal(clean('Book a room across midnight and then take it', 30), 'Book a room across midnight…');
  assert.equal(clean('short', 30), 'short');
  assert.ok(clean('x'.repeat(99), 30).length <= 30);
});

test('long words wrap without losing letters', () => {
  assert.equal(wrapCell('supercalifragilistic x', 8).join('').replace(/ /g, ''), 'supercalifragilisticx');
});
