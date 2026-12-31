import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { makeProject, write, sh, TRIO } from './helpers.mjs';
import { startRace, finishRace } from '../scripts/lib/race.mjs';
import { runTests } from '../scripts/lib/project.mjs';
import { copyEnv, typed, testsNoticeChanges } from '../scripts/lib/copies.mjs';
import { CLI } from '../scripts/lib/brief.mjs';
import { runBoxed } from '../scripts/lib/box.mjs';

const HOOK = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'hook.sh');
const start = (root, more = {}) => startRace({ cwd: root, task: 'change a', rivals: TRIO, ...more });

test('a project with several packages tests the packages of the copy', async (t) => {
  const pkg = (name, more) => JSON.stringify({ name, version: '1.0.0', type: 'module', ...more });
  const root = makeProject(t, { files: {
    '.gitignore': 'node_modules\n',
    'packages/a/package.json': pkg('@m/a', { exports: './index.js' }),
    'packages/a/index.js': 'export const a = () => 1;\n',
    'packages/b/package.json': pkg('@m/b'),
    'packages/b/b.test.js': "import test from 'node:test';\nimport assert from 'node:assert';\nimport { a } from '@m/a';\nimport { only } from 'only-b';\ntest('a', () => assert.equal(a() + only, 1));\n",
  } });
  // The way npm and pnpm install packages of the same project.
  fs.mkdirSync(path.join(root, 'node_modules/@m'), { recursive: true });
  fs.symlinkSync('../../packages/a', path.join(root, 'node_modules/@m/a'));
  write(root, 'packages/b/node_modules/only-b/package.json', pkg('only-b', { exports: './index.js' }));
  write(root, 'packages/b/node_modules/only-b/index.js', 'export const only = 0;\n');

  const race = await start(root);
  assert.equal(race.baseline.status, 'passed');
  write(race.rivals[0].tree, 'packages/a/index.js', 'export const a = () => 2;\n');
  const { rivals } = await finishRace(root, race.id);
  assert.equal(rivals[0].tests.status, 'failed', 'its own change is what gets tested');
  assert.deepEqual(rivals[0].files, ['packages/a/index.js'], 'and none of the links end up in its version');
  assert.equal(fs.readFileSync(path.join(root, 'packages/a/index.js'), 'utf8'), 'export const a = () => 1;\n');
});

test('a Python project that is installed as a link tests the copy', async (t) => {
  const root = makeProject(t, { files: {
    'pyproject.toml': '[project]\nname = "greet"\n',
    'src/greetpy/__init__.py': 'def a():\n    return 1\n',
    'tests/test_a.py': 'import unittest\nfrom greetpy import a\n\n\nclass T(unittest.TestCase):\n    def test_a(self):\n        self.assertEqual(a(), 1)\n',
  } });
  // What "pip install -e ." comes down to: the original is always on the path.
  const before = process.env.PYTHONPATH;
  process.env.PYTHONPATH = path.join(root, 'src');
  t.after(() => (before === undefined ? delete process.env.PYTHONPATH : (process.env.PYTHONPATH = before)));
  const command = 'python3 -m unittest discover -s tests';
  const race = await start(root, { test: command });
  const [{ tree, brief }] = race.rivals;
  assert.match(fs.readFileSync(brief, 'utf8'), /`PYTHONPATH="\$PWD\/src:\$PWD" python3 -m unittest discover -s tests`[\s\S]*original code instead of yours/);
  write(tree, 'src/greetpy/__init__.py', 'def a():\n    return 2\n');
  assert.equal((await runTests(tree, command)).status, 'failed');
  assert.equal(spawnSync('sh', ['-c', `cd "${tree}" && ${typed(tree, command)}`]).status, 1, 'also when an agent types it');
  assert.match((await runBoxed(null, tree, ['python3', '-c', 'import greetpy; print(greetpy.a())'])).stdout, /2/, 'and for attack scripts');
  assert.deepEqual(copyEnv(makeProject(t)), {}, 'other projects are left alone');
});

test('tests that never look at the copy are refused', async (t) => {
  const root = makeProject(t);
  const elsewhere = `node --test "${root}/test/greet.test.js"`;
  await assert.rejects(start(root, { test: elsewhere }), (e) => e.code === 'TESTS_ELSEWHERE' && /would mean nothing/.test(e.message));
  assert.equal(sh(root, 'worktree', 'list').split('\n').length, 1, 'nothing is left behind');
  assert.equal(sh(root, 'branch', '--list', 'bestoftree/*'), '');
  assert.equal((await start(root, { test: '' })).baseline.status, 'none', 'but racing without tests is fine');
});

test('settings and tests are not what gets broken, and no code means no answer', async (t) => {
  const root = makeProject(t, { files: { 'vite.config.js': 'export default {};\n' } });
  await testsNoticeChanges(root, 'node --test', 1);
  assert.equal(sh(root, 'diff', '--name-only'), 'src/greet.js');
  const empty = makeProject(t);
  sh(empty, 'rm', '-q', 'src/greet.js');
  assert.equal(await testsNoticeChanges(empty, 'true', 1), null);
});

test('collecting carries on where it stopped', async (t) => {
  const root = makeProject(t);
  const race = await start(root);
  for (const { id, tree } of race.rivals) write(tree, 'src/new.js', `export const by = '${id}';\n`);
  const all = await finishRace(root, race.id);
  // As if it had been stopped after the first rival.
  fs.rmSync(path.join(race.folder, 'results.json'));
  fs.writeFileSync(path.join(race.folder, 'partly.json'), JSON.stringify([{ ...all.rivals[0], minutes: 77 }]));
  const again = await finishRace(root, race.id);
  assert.deepEqual(again.rivals.map((r) => [r.id, r.outcome]), all.rivals.map((r) => [r.id, r.outcome]));
  assert.equal(again.rivals[0].minutes, 77, 'what was known is kept');
  assert.ok(!fs.existsSync(path.join(race.folder, 'partly.json')));
});

test('the hook is out of the way, with and without Node', () => {
  const run = (input, env = process.env) => spawnSync('/bin/sh', [HOOK, 'guard'], { input: JSON.stringify(input), encoding: 'utf8', env });
  const ordinary = { tool_name: 'Read', tool_input: { file_path: '/x' }, cwd: '/tmp' };
  const ours = { tool_name: 'Read', tool_input: { file_path: '/x' }, cwd: '/tmp', agent_type: 'best-of-tree:rival', agent_id: 'a' };
  const dir = path.dirname(spawnSync('/bin/sh', ['-c', 'command -v cat'], { encoding: 'utf8' }).stdout.trim());
  const bare = fs.mkdtempSync('/tmp/bestoftree-bin-');
  fs.symlinkSync(path.join(dir, 'cat'), path.join(bare, 'cat'));
  for (const env of [process.env, { PATH: bare }]) {
    const { status, stdout, stderr } = run(ordinary, env);
    assert.deepEqual([status, stdout, stderr], [0, '', '']);
  }
  assert.match(run(ours).stdout, /"permissionDecision":"deny"/, 'our own agents are still checked');
  assert.deepEqual([run(ours, { PATH: bare }).status, run(ours, { PATH: bare }).stderr], [0, '']);
  fs.rmSync(bare, { recursive: true });
});

test('tests that fail before the race stop it, with the reason and nothing left behind', async (t) => {
  const root = makeProject(t, { files: { '.gitignore': 'dist\n', 'test/built.test.js': "import '../dist/index.js';\n" } });
  write(root, 'dist/index.js', '');
  const cli = (...args) => spawnSync('node', [CLI, 'start', '--rivals', TRIO.join(','), ...args], { cwd: root, input: 'change a', encoding: 'utf8' });
  const { status, stderr } = cli();
  assert.equal(status, 1);
  assert.match(stderr, /fail in a fresh copy[\s\S]*only has what git tracks[\s\S]*Cannot find module/);
  assert.equal(sh(root, 'worktree', 'list').split('\n').length, 1);
  assert.equal(JSON.parse(cli('--test', 'mkdir -p dist && touch dist/index.js && node --test').stdout).testsBeforeRace, 'passed', 'building first is the way out');
  assert.equal(JSON.parse(cli('--no-tests').stdout).testsBeforeRace, 'none');
});

test('two races with the same task can start in the same second', async (t) => {
  const root = makeProject(t);
  const now = new Date('2030-01-01T00:00:00Z');
  const ids = [];
  for (let i = 0; i < 3; i += 1) ids.push((await start(root, { test: '', now })).id);
  assert.deepEqual(ids, ['20300101-000000-change-a', '20300101-000000-change-a-2', '20300101-000000-change-a-3']);
});
