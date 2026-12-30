import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { makeProject, write, sh, TRIO } from './helpers.mjs';
import { startRace, finishRace, saveMap, parseMap, checkLink, cleanRace } from '../scripts/lib/race.mjs';
import { logNotes, sameJoke } from '../scripts/lib/notes.mjs';
import { startSabotage, tryAttack, verifySabotage, readVersions, arenaOf, missingScripts } from '../scripts/lib/sabotage.mjs';
import { LAB } from '../scripts/lib/versions.mjs';
import { findBox, runBoxed } from '../scripts/lib/box.mjs';
import { judge, SABOTEUR_AGENT, RIVAL_AGENT } from '../scripts/lib/guard.mjs';
import { CLI, logCommand, tryCommand } from '../scripts/lib/brief.mjs';
import { report } from '../scripts/lib/report.mjs';

const HOOK = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'hook.mjs');
const attack = (name, more = {}) => ({ type: 'attack', name, title: `Try ${name}`, expected: 'It holds', because: 'the task says so', severity: 'serious', kind: 'other', ...more });

// Three versions of one feature. Only the Paranoid refuses bad quantities, and
// the Speedrunner's tests already fail.
async function finished(t, { failing = true } = {}) {
  const root = makeProject(t);
  const race = await startRace({ cwd: root, task: 'price an order', rivals: TRIO });
  const tree = (id) => race.rivals.find((r) => r.id === id).tree;
  write(tree('minimalist'), 'src/price.js', 'export const price = (n) => n * 100;\n');
  write(tree('paranoid'), 'src/price.js', "export const price = (n) => { if (!(n > 0)) throw new Error('no'); return n * 100; };\n");
  write(tree('speedrunner'), 'src/price.js', 'export const price = (n) => n * 100;\n');
  if (failing) write(tree('speedrunner'), 'src/greet.js', 'export const greet = () => "broken";\n');
  for (const id of ['minimalist', 'paranoid']) logNotes(root, race.id, id, [{ type: 'decision', question: 'Bad quantity?', choice: id === 'paranoid' ? 'refuse' : 'nothing', why: 'x' }]);
  await finishRace(root, race.id);
  const started = await startSabotage(root, race.id);
  const { letters } = readVersions(race.folder);
  const letterOf = (id) => Object.keys(letters).find((l) => letters[l] === id);
  const put = (id, name, text) => write(arenaOf(race.folder, letterOf(id)), `${LAB}/${name}`, text);
  const both = (name, text) => ['minimalist', 'paranoid'].forEach((id) => put(id, name, text));
  return { root, race, started, letterOf, put, both };
}
const MINUS = `import { price } from '../src/price.js';
let owed;
try { owed = price(-3); } catch { owed = 'refused'; }
console.log(owed < 0 ? 'BROKEN: owed ' + owed : 'HELD: ' + owed);
`;

test('the Saboteur gets the versions without the names', async (t) => {
  const { root, race, started } = await finished(t);
  assert.deepEqual(started.versions, ['A', 'B']);
  assert.deepEqual(started.skipped, [{ id: 'speedrunner', reason: 'its tests fail' }]);
  const brief = fs.readFileSync(started.brief, 'utf8');
  assert.doesNotMatch(brief, /minimalist|paranoid|speedrunner/i);
  assert.match(brief, /src\/price\.js/);
  assert.equal(sh(root, 'status', '--porcelain'), '');
  await assert.rejects(startSabotage(root, race.id), /already been called/);
});

test('only breaks that repeat are proven, and each version answers for itself', async (t) => {
  const { root, race, letterOf, put, both } = await finished(t);
  const name = 'minus-three';
  both(`${name}.mjs`, MINUS);
  both('flips.mjs', `import fs from 'node:fs'; import path from 'node:path';
const f = path.join(import.meta.dirname, 'count'); const n = fs.existsSync(f) ? 1 : 0; fs.writeFileSync(f, '');
console.log(n ? 'HELD: calm' : 'BROKEN: panic');`);
  both('second-way.mjs', MINUS);
  both('calm.mjs', "console.log(1 ? 'HELD: calm' : 'BROKEN');");
  both('crashes.mjs', "import '../src/nothing.js'; console.log('BROKEN or HELD');");
  both('rigged.mjs', "console.log('BROKEN: trust me');");
  both('exits-badly.mjs', "console.log('BROKEN: x'); if (0) console.log('HELD'); process.exit(3);");
  put('minimalist', 'half.mjs', "console.log(1 ? 'HELD: fine' : 'BROKEN');");
  const all = [name, 'second-way', 'calm', 'flips', 'crashes', 'rigged', 'exits-badly', 'half'];
  const reply = logNotes(root, race.id, 'saboteur', all.map((n) => attack(n)));
  assert.deepEqual(reply, [`Still to write: half on version ${letterOf('paranoid')}.`]);
  logNotes(root, race.id, 'saboteur', [{ type: 'say', text: 'B, that was easy.' }]);
  assert.equal((await tryAttack(root, race.id, letterOf('minimalist'), name)).outcome, 'broke');

  const saved = await verifySabotage(root, race.id);
  const outcome = (n, id) => saved.attacks.find((a) => a.name === n).results[id].outcome;
  assert.equal(outcome(name, 'minimalist'), 'broke');
  assert.equal(outcome(name, 'paranoid'), 'held');
  for (const n of ['flips', 'crashes', 'rigged', 'exits-badly']) assert.equal(outcome(n, 'minimalist'), 'unproven', n);
  assert.equal(outcome('half', 'paranoid'), 'not tried');
  assert.ok(fs.existsSync(path.join(root, saved.attacks[0].results.minimalist.proof)));
  assert.equal(sh(root, 'worktree', 'list').split('\n').length, 4, 'the attack copies are gone');

  saveMap(root, race.id, parseMap(`split | Bad quantity? | minimalist#1 nothing !${name} !second-way | paranoid#1 refuse`));
  assert.throws(() => saveMap(root, race.id, parseMap(`split | Bad quantity? | minimalist#1 nothing | paranoid#1 refuse !${name}`)), /not proven against paranoid/);
  const text = report(root, race.id);
  assert.match(text, /Try minus-three\s+BROKE \(serious\)\s+held/);
  assert.match(text, /The Minimalist: owed -300/);
  assert.match(text, /The Speedrunner was not attacked: its tests fail/);
  assert.match(text, /To the Saboteur, A was the (Minimalist|Paranoid), B was the (Minimalist|Paranoid)/);
  assert.match(text, /4 more attacks proved nothing and were thrown out/);
  assert.match(text, /\^ saboteur got in:\s+minus three, second\s+way/);
  assert.match(text, /Everyone survived:\n {2}- Try calm\n/);
  assert.match(text, /exactly as it was/);
});

test('a script cannot spoil the next run', async (t) => {
  const { root, race, both } = await finished(t);
  both('vandal.mjs', `import fs from 'node:fs';
const was = fs.readFileSync('src/price.js', 'utf8'); fs.writeFileSync('src/price.js', 'gone'); fs.writeFileSync('junk.txt', '');
console.log(was === 'gone' ? 'BROKEN: spoiled' : 'HELD: fresh');`);
  logNotes(root, race.id, 'saboteur', [attack('vandal')]);
  const saved = await verifySabotage(root, race.id);
  assert.deepEqual(Object.values(saved.attacks[0].results).map((r) => r.outcome), ['held', 'held']);
});

test('a copy that points at another repository stops the race', async (t) => {
  const { root, race } = await finished(t);
  const tree = arenaOf(race.folder, 'A');
  checkLink(root, tree);
  const link = path.join(tree, '.git');
  const honest = fs.readFileSync(link, 'utf8');
  for (const lie of [`gitdir: ${path.join(root, '.git')}\n`, 'gitdir: /nowhere\n', honest.replace(/[^/]+\n$/, 'B\n')]) {
    fs.writeFileSync(link, lie);
    assert.throws(() => checkLink(root, tree), /tampered/, lie);
  }
});

test('the locked box keeps scripts in', async (t) => {
  const root = makeProject(t);
  const box = await findBox(root);
  if (!box) {
    assert.ok(!process.env.REQUIRE_BOX, 'this computer should have a locked box');
    return t.skip('this computer has no locked box');
  }
  const inside = path.join(root, 'inside');
  fs.mkdirSync(inside);
  fs.writeFileSync(path.join(inside, '.git'), 'gitdir: x');
  const server = http.createServer((_, res) => res.end('hi')).listen(0);
  t.after(() => server.close());
  process.env.MY_SECRET_TOKEN = 'hunter2';
  const escaped = path.join(os.homedir(), `bestoftree-escape-${process.pid}`);
  t.after(() => fs.rmSync(escaped, { force: true }));
  const script = `
const fs = require('fs'), net = require('net'), http = require('http');
const can = (f) => { try { f(); return true; } catch { return false; } };
const connect = (port, host) => new Promise((done) => { const s = net.connect({ port, host, timeout: 3000 }); s.on('connect', () => done(true)); s.on('error', () => done(false)); s.on('timeout', () => done(false)); });
(async () => {
  const own = http.createServer((q, r) => r.end('ok')); await new Promise((r) => own.listen(0, '127.0.0.1', r));
  console.log(JSON.stringify({
    inside: can(() => fs.writeFileSync('a', '1')),
    scratch: can(() => fs.writeFileSync(require('os').tmpdir() + '/a', '1')),
    project: can(() => fs.writeFileSync('../package.json', '1')),
    home: can(() => fs.writeFileSync(${JSON.stringify(escaped)}, '1')),
    link: can(() => fs.writeFileSync('.git', 'gitdir: elsewhere')),
    secret: process.env.MY_SECRET_TOKEN || null,
    localhost: await connect(own.address().port, '127.0.0.1'),
    internet: await connect(443, '1.1.1.1'),
  }));
  process.exit();
})();`;
  const run = await runBoxed(box, inside, ['node', '-e', script]);
  delete process.env.MY_SECRET_TOKEN;
  assert.equal(run.status, 'passed', run.tail);
  assert.deepEqual(JSON.parse(run.stdout), { inside: true, scratch: true, project: false, home: false, link: false, secret: null, localhost: true, internet: false });
});

test('a script that never ends is stopped, along with what it started', async (t) => {
  const root = makeProject(t);
  const run = await runBoxed(await findBox(root), root, ['node', '-e', "require('child_process').spawn('sleep', ['60'], { stdio: 'inherit' }); setInterval(() => {}, 1e3)"], { timeoutMs: 500 });
  assert.equal(run.status, 'timeout');
  assert.ok(run.seconds < 5);
});

test('the Saboteur can write attack scripts and nothing else', async (t) => {
  const { root, race, started } = await finished(t);
  const ask = (tool_name, tool_input, more = {}) => judge({ agent_type: SABOTEUR_AGENT, agent_id: 's1', cwd: root, tool_name, tool_input, ...more });
  assert.equal(ask('Read', { file_path: race.rivals[0].brief }).decision, 'deny', 'it cannot pose as a rival');
  assert.equal(ask('Read', { file_path: started.brief }).decision, undefined);
  const a = arenaOf(race.folder, 'A');
  assert.equal(ask('Write', { file_path: path.join(a, LAB, 'x.mjs') }).decision, 'allow');
  assert.equal(ask('Read', { file_path: path.join(a, 'src/price.js') }).decision, undefined);
  for (const file_path of [path.join(a, 'src/price.js'), path.join(a, LAB), path.join(a, LAB, '../src/x.js'), path.join(root, LAB, 'x.mjs'), path.join(race.rivals[0].tree, LAB, 'x.mjs')]) {
    assert.equal(ask('Write', { file_path }).decision, 'deny', file_path);
  }
  for (const file_path of [path.join(race.folder, 'versions.json'), path.join(race.folder, 'events.jsonl'), path.join(race.rivals[0].tree, 'src/price.js'), race.rivals[0].brief]) {
    assert.equal(ask('Read', { file_path }).decision, 'deny', file_path);
  }
  const bash = (command) => ask('Bash', { command }).decision;
  const boxed = readVersions(race.folder).box ? 'allow' : undefined;
  assert.equal(bash(`${tryCommand(race)} A minus-three`), boxed, 'without a locked box the user is asked');
  assert.equal(bash(`${logCommand(race, 'saboteur')} <<'NOTES'\n{}\nNOTES`), 'allow');
  for (const command of ['ls', `cd "${a}" && npm test`, `${tryCommand(race)} A minus-three; ls`, `${tryCommand(race)} A ../../x`, `${tryCommand(race)} A x\nls`, `node "${CLI}" verify ${race.id}`, `${logCommand(race, 'paranoid')} <<'NOTES'\n{}\nNOTES`]) {
    assert.equal(bash(command), 'deny', command);
  }
  const rival = judge({ agent_type: RIVAL_AGENT, agent_id: 'r1', cwd: root, tool_name: 'Read', tool_input: { file_path: started.brief } });
  assert.equal(rival.decision, 'deny', 'and a rival cannot pose as the Saboteur');
});

test('verifying asks the user first when there is no locked box', async (t) => {
  const { root, race } = await finished(t);
  const verify = () => judge({ tool_name: 'Bash', tool_input: { command: `node "${CLI}" verify ${race.id}` }, cwd: root });
  const file = path.join(race.folder, 'versions.json');
  const versions = JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.writeFileSync(file, JSON.stringify({ ...versions, box: 'bubblewrap' }));
  assert.equal(verify().decision, 'allow');
  fs.writeFileSync(file, JSON.stringify({ ...versions, box: null }));
  assert.equal(verify(), null);
});

test('the Saboteur is sent back once if it skipped a version', async (t) => {
  const { root, race, started, put } = await finished(t);
  const base = { agent_type: SABOTEUR_AGENT, agent_id: 's1', cwd: root };
  judge({ ...base, tool_name: 'Read', tool_input: { file_path: started.brief } });
  const stop = (more = {}) => spawnSync('node', [HOOK, 'usage'], { input: JSON.stringify({ ...base, ...more }), encoding: 'utf8' }).stdout;
  assert.match(stop(), /haven't logged any attacks/);
  put('minimalist', 'minus-three.mjs', MINUS);
  logNotes(root, race.id, 'saboteur', [attack('minus-three')]);
  assert.match(stop(), /Still to write: minus-three on version/);
  assert.equal(stop({ stop_hook_active: true }), '');
  put('paranoid', 'minus-three.mjs', MINUS);
  assert.deepEqual(missingScripts(race.folder), []);
  assert.equal(stop(), '');
});

test('attack notes are checked, and only the Saboteur can log them', async (t) => {
  const { root, race } = await finished(t);
  const log = (note) => () => logNotes(root, race.id, 'saboteur', [note]);
  assert.throws(log(attack('../up')), /"name" must look like/);
  assert.throws(log(attack('fine', { severity: 'huge' })), /one of serious, minor/);
  assert.throws(log(attack('fine', { because: '' })), /needs "because"/);
  assert.throws(log({ type: 'decision', question: 'a', choice: 'b', why: 'c' }), /must be one of stage, attack, say/);
  assert.throws(() => logNotes(root, race.id, 'paranoid', [attack('fine')]), /already finished/);
});

test('cleaning up also removes the attack copies', async (t) => {
  const { root, race } = await finished(t);
  cleanRace(root, race.id, { deleteBranches: true });
  assert.equal(sh(root, 'worktree', 'list').split('\n').length, 1);
  assert.equal(sh(root, 'branch', '--list', 'bestoftree/*'), '');
});

test('the same joke is only told once', () => {
  const first = 'The cart line is called data2. I searched the whole file for data1, in case it had family.';
  assert.equal(sameJoke("There's a variable in here called data2. I looked for data1. Nobody talks about data1.", [first]), 'data2');
  assert.ok(sameJoke('Three totals on one receipt is a threat.', ['A receipt with three totals is just a threat.']));
  const different = [
    first,
    "The Paranoid hasn't started yet. Presumably still reading the threat model for a mug and a pen.",
    'The shop sells a mug and a pen. I have given it a sovereign discount authority with two founding member states.',
    'You can currently add minus three mugs and the shop owes you money.',
  ];
  different.forEach((line, i) => assert.equal(sameJoke(line, different.filter((_, j) => j !== i)), null, line));
});
