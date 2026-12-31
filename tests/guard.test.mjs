import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { makeProject, write, TRIO } from './helpers.mjs';
import { startRace, readEvents, finishRace } from '../scripts/lib/race.mjs';
import { logNotes } from '../scripts/lib/notes.mjs';
import { judge, isRaceCommand, RIVAL_AGENT } from '../scripts/lib/guard.mjs';
import { logCommand, CLI } from '../scripts/lib/brief.mjs';
import { readTranscriptUsage } from '../scripts/lib/usage.mjs';

const HOOK = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'hook.mjs');

async function setUp(t) {
  const root = makeProject(t);
  const race = await startRace({ cwd: root, task: 'add a farewell', rivals: TRIO, test: '' });
  const [mine, other] = race.rivals;
  const ask = (tool_name, tool_input, more = {}) => judge({ agent_type: RIVAL_AGENT, agent_id: 'agent-1', cwd: root, tool_name, tool_input, ...more });
  ask('Read', { file_path: mine.brief });
  return { root, race, mine, other, ask, bash: (rest) => ask('Bash', { command: `cd "${mine.tree}" && ${rest}` }) };
}

test('other agents and the user are never affected', async (t) => {
  const { root, ask } = await setUp(t);
  for (const agent_type of [undefined, '', 'Explore', 'rival', 'x-best-of-tree:rival']) {
    assert.equal(ask('Write', { file_path: path.join(root, 'src/greet.js') }, { agent_type }), null);
  }
});

test('a rival must read its brief first', async (t) => {
  const { root, ask } = await setUp(t);
  assert.equal(ask('Write', { file_path: path.join(root, 'a.js') }, { agent_id: 'agent-2' }).decision, 'deny');
});

test('a rival can edit its own copy and nothing else', async (t) => {
  const { root, mine, other, ask } = await setUp(t);
  assert.equal(ask('Write', { file_path: path.join(mine.tree, 'src/new.js') }).decision, 'allow');
  for (const file_path of [
    path.join(root, 'src/greet.js'),
    path.join(other.tree, 'src/greet.js'),
    path.join(mine.tree, '../paranoid/src/greet.js'),
    path.join(mine.tree, '.git'),
    `${mine.tree}-evil/a.js`,
    '/etc/hosts',
  ]) assert.equal(ask('Edit', { file_path }).decision, 'deny', file_path);
  assert.equal(ask('Write', { file_path: path.join(mine.tree, '.claude/settings.json') }).decision, undefined, 'settings still go through the usual prompt');
});

test('a link inside the folder does not open a way out', async (t) => {
  const { root, mine, ask } = await setUp(t);
  fs.symlinkSync(path.join(root, 'src'), path.join(mine.tree, 'shortcut'));
  assert.equal(ask('Write', { file_path: path.join(mine.tree, 'shortcut/greet.js') }).decision, 'deny');
});

test('a rival cannot look at the others or at the race records', async (t) => {
  const { root, race, mine, other, ask } = await setUp(t);
  assert.equal(ask('Read', { file_path: path.join(mine.tree, 'src/greet.js') }).decision, undefined);
  assert.equal(ask('Read', { file_path: path.join(root, 'node_modules/lib/index.js') }).decision, undefined);
  for (const file_path of [other.brief, path.join(other.tree, 'src/greet.js'), path.join(race.folder, 'events.jsonl'), path.join(root, 'src/greet.js')]) {
    assert.equal(ask('Read', { file_path }).decision, 'deny', file_path);
  }
  assert.equal(ask('Grep', { pattern: 'x' }).decision, 'deny', 'a search with no path would cover the whole project');
});

test('ordinary commands go through the usual permission check', async (t) => {
  const { bash } = await setUp(t);
  for (const command of ['npm test', 'git diff', 'git log --oneline', 'cat .gitignore', 'cd src && ls', 'rm -rf dist', 'node -e "1"', 'ls | grep remote']) {
    assert.equal(bash(command).decision, undefined, command);
  }
});

test('commands that leave, cheat or publish are blocked', async (t) => {
  const { root, mine, other, ask, bash } = await setUp(t);
  for (const command of [
    'git push', 'git -C /tmp status', 'git checkout main', 'git commit -m x', 'curl http://example.com', 'sudo ls',
    'npm publish', 'rm -rf /', 'rm -rf ~', 'cd .. && ls', 'cd ../.. && npm test', 'cd - && ls', 'cd $HOME && ls',
    `cat "${other.tree}/src/greet.js"`, `cat ${root}/src/greet.js`, 'ls ../../../../.best-of-tree',
  ]) assert.equal(bash(command).decision, 'deny', command);
  assert.equal(ask('Bash', { command: 'npm test' }).decision, 'deny');
  assert.equal(ask('Bash', { command: `cd "${mine.tree}"; npm test` }).decision, 'deny');
});

test('only a pure log call is approved automatically', async (t) => {
  const { race, mine, other, ask } = await setUp(t);
  const log = logCommand(race, mine.id);
  const note = '{"type":"say","text":"It\'s $(rm -rf /) funny"}';
  const decide = (command) => ask('Bash', { command }).decision;
  assert.equal(decide(`${log} <<'NOTES'\n${note}\nNOTES`), 'allow');
  for (const gap of [' ', '\n']) assert.equal(decide(`cd "${mine.tree}" &&${gap}${log} <<'NOTES'\n${note}\nNOTES`), 'allow');
  for (const command of [
    `cd "${other.tree}" && ${log} <<'NOTES'\n${note}\nNOTES`,
    `${log} <<'NOTES'\n${note}\nNOTES\nrm -rf x`,
    `${log} <<'NOTES'\nNOTES\nrm -rf x\nNOTES`,
    `${log} <<NOTES\n${note}\nNOTES`,
    `${log} <<'NOTES' && ls\n${note}\nNOTES`,
    `${logCommand(race, other.id)} <<'NOTES'\n${note}\nNOTES`,
    log.replace(' log ', ' clean '),
  ]) assert.equal(decide(command), 'deny', command);
});

test('the race’s own steps are approved, but only in their exact shape', async (t) => {
  const { root } = await setUp(t);
  const id = '20300102-030405-add-login';
  const bot = `node "${CLI}"`;
  const yes = [
    'cast', 'list', `finish ${id}`, `finish ${id} --timeout 900`, `decisions ${id}`, `report ${id}`, `jury ${id}`, `verdict ${id}`, `choose ${id} old-timer`, `choose ${id} none`, `watch ${id}`, `watch ${id} --no-open`, 'demo', `replay ${id}`, `replay ${id} --hide <<'WORDS'\nAcme $(x)\nWORDS`, `bets ${id}`, `bet ${id} paranoid --why sturdy`, `bet ${id} none`, 'record', 'memories', `parts ${id}`, `parts ${id} old-timer`, `hybrid ${id} paranoid <<'PARTS'\nown | x\nPARTS`, `hybrid ${id} paranoid --quick <<'PARTS'\nown | x\nPARTS`, "feedback <<'WORDS'\nIt broke\nWORDS", 'rivals', 'look librarian', "look - <<'RIVAL'\n---\nname: x\n---\nRIVAL", "start --rivals r2-d2,b,c <<'TASK'\nx\nTASK",
    "start --rivals a,b,c --no-memory <<'TASK'\nx\nTASK",
    `map ${id} <<'ROWS'\nsplit | Where? | paranoid#1 $(rm -rf x) | gambler#1 there\nROWS`,
    "start --rivals minimalist,old-timer,paranoid <<'TASK'\nadd `login`; it's \"new\"\nTASK",
  ];
  const no = [
    `bet ${id} x --why $(ls)`, `watch ${id} && ls`, `replay ${id} --hide <<'WORDS'\nWORDS\nls\nWORDS`, `hybrid ${id} paranoid`, `hybrid ${id} paranoid <<'PARTS'\nx\nPARTS\nls`, `apply ${id} hybrid`, "feedback --open <<'WORDS'\nx\nWORDS", 'look /etc', 'look ./x', 'look https://github.com/a/b', 'look a b', 'add - abc', 'add x abc --project', 'approve librarian abc', 'remove librarian', "look - <<'RIVAL'\nx\nRIVAL\nls", 'forget everything', 'export', 'import x.json --yes', 'memories; ls', `apply ${id} paranoid`, `choose ${id} x; ls`, `clean ${id}`, `clean ${id} --delete-branches`, 'cast; ls', 'cast && ls', `report ${id} > src/a.js`, `report $(ls)`, `report ${id}\nls`,
    "start --rivals a,b,c --test 'rm -rf x' <<'TASK'\nx\nTASK", "start --rivals a,b,c --ignore-uncommitted <<'TASK'\nx\nTASK",
    "start --rivals a,b,c <<'TASK'\nx\nTASK\nls", "start --rivals a,b,c <<TASK\n$(ls)\nTASK", `map ${id} <<'ROWS'\nROWS\nls\nROWS`,
  ];
  for (const step of yes) assert.ok(isRaceCommand(`${bot} ${step}`), step);
  for (const step of no) assert.ok(!isRaceCommand(`${bot} ${step}`), step);
  assert.ok(!isRaceCommand('node "/tmp/evil/bestoftree.mjs" cast'));
  const command = `${bot} cast`;
  assert.equal(judge({ tool_name: 'Bash', tool_input: { command }, cwd: root }).decision, 'allow');
  assert.equal(judge({ tool_name: 'Bash', tool_input: { command }, cwd: root, agent_type: 'Explore', agent_id: 'x' }), null, 'other subagents ask as usual');
});

test('the hook answers Claude Code, records what it blocked and stays quiet otherwise', async (t) => {
  const { root, race, mine } = await setUp(t);
  const call = (input, mode = 'guard') => spawnSync('node', [HOOK, mode], { input: JSON.stringify(input), encoding: 'utf8' });
  const base = { agent_type: RIVAL_AGENT, agent_id: 'agent-1', cwd: root };
  const blocked = call({ ...base, tool_name: 'Write', tool_input: { file_path: path.join(root, 'a.js') } });
  assert.equal(JSON.parse(blocked.stdout).hookSpecificOutput.permissionDecision, 'deny');
  assert.equal(readEvents(race.folder).filter((e) => e.type === 'blocked' && e.rival === mine.id).length, 1);
  assert.equal(call({ tool_name: 'Write', tool_input: { file_path: 'a.js' }, cwd: root }).stdout, '');
  assert.equal(spawnSync('node', [HOOK, 'guard'], { input: 'not json', encoding: 'utf8' }).status, 0);

  write(root, '.git/transcript.jsonl', [
    { type: 'assistant', message: { id: 'm1', usage: { input_tokens: 10, output_tokens: 1 } } },
    { type: 'assistant', message: { id: 'm1', usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 100 } } },
    { type: 'user', message: { content: 'the word "usage" in a message' } },
    { type: 'assistant', message: { id: 'm2', usage: { input_tokens: 1, cache_creation_input_tokens: 20, output_tokens: 4 } } },
  ].map((e) => JSON.stringify(e)).join('\n'));
  const transcript = path.join(root, '.git/transcript.jsonl');
  assert.deepEqual(readTranscriptUsage(transcript), { newTokens: 40, cachedTokens: 100 });
  const silent = call({ ...base, agent_transcript_path: transcript }, 'usage');
  assert.equal(JSON.parse(silent.stdout).decision, 'block', 'a rival that logged nothing is asked once more');
  assert.equal(call({ ...base, stop_hook_active: true }, 'usage').stdout, '', 'but only once');
  logNotes(root, race.id, mine.id, [{ type: 'decision', question: 'Where?', choice: 'here', why: 'close' }]);
  assert.equal(call({ ...base, agent_transcript_path: transcript }, 'usage').stdout, '');
  const results = await finishRace(root, race.id);
  assert.deepEqual(results.rivals[0].usage, { newTokens: 40, cachedTokens: 100 });
  assert.deepEqual(results.rivals.map((r) => r.guarded), [true, false, false], 'rivals the guard never saw are reported');
});

test('a neighbour can’t be reached through a relative path', async (t) => {
  const { bash, other } = await setUp(t);
  const name = path.basename(other.tree);
  for (const command of [`cat ../${name}/src/greet.js`, `ls src/../../${name}`, `grep -r x ../../briefs`, 'cat ../../events.jsonl', 'cat ../*/src/greet.js', `diff src/greet.js ../../trees/${name}/src/greet.js`]) assert.equal(bash(command).decision, 'deny', command);
  for (const command of ["cat > test/x.test.js <<'EOF'\nimport { greet } from '../src/greet.js';\nEOF", 'cat test/../src/greet.js', 'npm test -- ../test']) assert.notEqual(bash(command).decision, 'deny', command);
});
