import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { makeProject, write, sh, TRIO } from './helpers.mjs';
import { startRace, finishRace, saveMap, chooseVersion, appendEvent } from '../scripts/lib/race.mjs';
import { logNotes } from '../scripts/lib/notes.mjs';
import { startSabotage, verifySabotage, readVersions, arenaOf } from '../scripts/lib/sabotage.mjs';
import { startJury, readBench, reachVerdict } from '../scripts/lib/jury.mjs';
import { openBets, placeBet } from '../scripts/lib/bets.mjs';
import { LAB } from '../scripts/lib/versions.mjs';
import { CLI } from '../scripts/lib/brief.mjs';
import { makeShareable, leftovers, BLACK } from '../scripts/lib/share.mjs';

// Made up, and put together here so that no scanner mistakes them for real ones.
const j = (...parts) => parts.join('');
const SECRETS = {
  anthropic: j('sk-', 'ant-api03-', 'Zx9'.repeat(12)),
  github: j('ghp', '_', 'a1B2'.repeat(9)),
  aws: j('AKIA', 'IOSFODNN7EXAMPLE'),
  stripe: j('sk', '_live_', '4eC39HqLyjWDarjtT1zdp7dc'),
  slack: j('xoxb', '-123456789012-abcdefGHIJKL'),
  jwt: j('eyJhbGciOiJIUzI1NiJ9', '.', 'eyJzdWIiOiIxMjM0NTY3ODkwIn0', '.', 'dozjgNryP4J3jVmN'),
  database: 'postgres://shop:hunter22@db.internal:5432/orders',
  mongo: 'mongodb+srv://cluster0.example.net/shop',
  password: 'password: "correct horse"',
  apiKey: 'API_KEY=abc123def456ghi',
  random: 'Zk3vQ9xT7mB1nL5pR8wY2cF6',
  hash: '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08',
  email: 'ada.private+shop@example.co.uk',
  gitName: 'Private Person',
  firstName: 'Private',
  gitEmail: 'private@example.com',
};
const loaded = (root, key) => `Uses ${SECRETS[key]} from ${root}/src/greet.js:12 and src/secret-plans.py, test/greet.test.js too`;

async function stuffed(t, { keep = 'minimalist' } = {}) {
  const root = makeProject(t);
  const race = await startRace({ cwd: root, task: `greet people, see src/greet.js and ${SECRETS.email}`, rivals: TRIO, test: '' });
  const keys = Object.keys(SECRETS);
  TRIO.forEach((id, i) => {
    write(race.rivals.find((r) => r.id === id).tree, 'src/price.js', 'export const price = (n) => n;\n');
    logNotes(root, race.id, id, [
      ...keys.slice(i * 5, i * 5 + 6).map((key) => ({ type: 'decision', question: loaded(root, key), choice: loaded(root, key), over: loaded(root, key), why: loaded(root, key), file: 'src/price.js:1' })),
      { type: 'say', text: `Only ${id} knows ${SECRETS[keys[i]]}` },
    ]);
  });
  await finishRace(root, race.id);
  openBets(root, race.id);
  placeBet(root, race.id, 'paranoid', 'sturdy');
  await startSabotage(root, race.id);
  for (const letter of Object.keys(readVersions(race.folder).letters)) write(arenaOf(race.folder, letter), `${LAB}/leak.mjs`, `console.log(1 ? 'BROKEN: saw ${SECRETS.github} in ${root}/src/price.js' : 'HELD');`);
  logNotes(root, race.id, 'saboteur', [{ type: 'attack', name: 'leak', title: `Read ${SECRETS.aws}`, expected: loaded(root, 'database'), because: loaded(root, 'jwt'), severity: 'minor', kind: 'access' }]);
  await verifySabotage(root, race.id);
  startJury(root, race.id);
  for (const juror of ['juror-1', 'juror-2']) {
    const letters = Object.keys(readBench(race.folder)[juror].letters);
    logNotes(root, race.id, juror, [
      { type: 'ruling', attack: 'leak', versions: letters.join(','), ruling: 'minor', why: loaded(root, 'stripe') },
      ...letters.map((version) => ({ type: 'point', version, side: 'for', point: loaded(root, 'slack'), cite: 'src/price.js:1' })),
      { type: 'verdict', ranking: letters.join(','), margin: 'close', why: loaded(root, 'password') },
    ]);
  }
  reachVerdict(root, race.id);
  saveMap(root, race.id, [{ question: loaded(root, 'email').slice(0, 130), result: 'split', cells: { minimalist: { decision: 'minimalist#1', label: 'cart.js' }, paranoid: { decision: 'paranoid#1', label: 'AKIAIOSFODNN7EXAMPLE' } } }]);
  if (keep) chooseVersion(root, race.id, keep);
  return { root, race };
}

test('nothing planted survives, wherever it was written', async (t) => {
  const { root, race } = await stuffed(t);
  const { data, removed } = makeShareable(root, race.id);
  const text = JSON.stringify(data);
  for (const [kind, secret] of Object.entries(SECRETS)) assert.ok(!text.includes(secret), `${kind} is gone`);
  for (const part of ['hunter22', 'correct horse', 'db.internal', 'abc123def456ghi', 'greet.js', 'price.js', 'secret-plans', '.test.js', root, path.basename(root), race.id, 'bestoftree/']) assert.ok(!text.includes(part), `${part} is gone`);
  assert.doesNotMatch(text, /\d{4}-\d{2}-\d{2}/);
  assert.doesNotMatch(text, /tokens|branch|startedAt|record|minutes/i);
  for (const kind of ['file name', 'branch name', 'key', 'token', 'password', 'email address', 'personal name']) assert.ok(removed[kind] > 0, `${kind} was counted`);
});

test('the story survives: rivals, attacks, verdict, map and your bet', async (t) => {
  const { root, race } = await stuffed(t);
  const { data } = makeShareable(root, race.id);
  assert.deepEqual(data.maker, { bet: 'paranoid', kept: 'minimalist', chose: true });
  assert.ok(!data.events.some((e) => ['bet', 'choice'].includes(e.type)), 'your bet is not part of what they watch');
  assert.ok(data.events.some((e) => e.type === 'bets'), 'but they get to place their own');
  assert.equal(data.sabotage.attacks[0].name, 'a1');
  assert.equal(data.verdict.rulings[0].attack, 'a1');
  assert.equal(data.verdict.jurors[0].points[0].cite, 'a line of its code');
  assert.equal(data.map[0].cells.paranoid.label, BLACK);
});

const say = async (t, lines, options) => {
  const root = makeProject(t, { files: { Makefile: 'x:\n', 'lib/odd.name': '1' } });
  const race = await startRace({ cwd: root, task: 'say things', rivals: TRIO, test: '' });
  write(race.rivals[0].tree, 'a.js', '1');
  lines.forEach((why) => appendEvent(race.folder, { type: 'decision', rival: 'minimalist', question: 'q', choice: 'c', why }));
  await finishRace(root, race.id);
  appendEvent(race.folder, { type: 'decision', rival: 'paranoid', question: 'q', choice: 'c', why: 'w' });
  saveMap(root, race.id, [{ question: 'q', result: 'agree', cells: { minimalist: { decision: 'minimalist#1', label: 'x' }, paranoid: { decision: 'paranoid#1', label: 'x' } } }]);
  const made = makeShareable(root, race.id, options);
  return { ...made, said: made.data.events.filter((e) => e.type === 'decision').map((e) => e.why).slice(0, lines.length) };
};
test('sentences still read well without their file names', async (t) => {
  const pairs = {
    'One placeOrder function in the existing src/cart.js': 'One placeOrder function in the existing file',
    'Its own object in `src/stock.js:16`, passed into placeOrder': 'Its own object in a file, passed into placeOrder',
    'A SQLite file next to rooms.py': 'A SQLite file next to the code',
    'It saves to saved-carts/ by default.': 'It saves to a file by default.',
    'Run it from the Makefile or odd.name': 'Run it from the file or a file',
    'Works in Node.js and Next.js, e.g. for read/write and and/or logic, 50/50.': 'Works in Node.js and Next.js, e.g. for read/write and and/or logic, 50/50.',
    'The password is checked twice; token = getToken() stays.': 'The password is checked twice; token = getToken() stays.',
    'A total of 1.5 or 10% off, v2.1 of the API.': 'A total of 1.5 or 10% off, v2.1 of the API.',
  };
  const { said } = await say(t, Object.keys(pairs));
  assert.deepEqual(said, Object.values(pairs));
});

test('words you choose are blacked out everywhere, whatever their case', async (t) => {
  const { said, removed, data } = await say(t, ['Acme wants it', 'for ACME only, not acme.'], { hide: ['acme', ' '] });
  assert.deepEqual(said, [`${BLACK} wants it`, `for ${BLACK} only, not ${BLACK}.`]);
  assert.equal(removed['word you chose'], 3);
  assert.doesNotMatch(JSON.stringify(data), /acme/i);
});

test('what only you can judge is listed with its sentence', async (t) => {
  const { check } = await say(t, ['I double-booked Ana and Bob Stone in elm.', 'First, Remove it.', 'Then remove it again.', 'Calls placeOrder and tax_rate.', 'See https://shop.example/admin?x=1 at 10.0.0.12, or phone +44 20 7946 0958.']);
  const kinds = Object.fromEntries(check.map((c) => [c.word, c.kind]));
  assert.equal(kinds.Ana, 'possible name');
  assert.equal(kinds.Remove, undefined);
  assert.equal(kinds['Bob Stone'], 'possible name');
  assert.equal(kinds.placeOrder, 'name from the code');
  assert.equal(kinds.tax_rate, 'name from the code');
  assert.equal(kinds['10.0.0.12'], 'network address');
  assert.equal(kinds['https://shop.example/admin?x=1'], 'web address');
  assert.equal(kinds['+44 20 7946 0958'], 'long number');
  assert.match(check.find((c) => c.word === 'Ana').sentence, /double-booked/);
});

test('weaknesses of the version you kept come with a warning', async (t) => {
  const { root, race } = await stuffed(t);
  const { weaknesses } = makeShareable(root, race.id);
  assert.equal(weaknesses.rival, 'The Minimalist');
  assert.equal(weaknesses.kept, true);
  assert.deepEqual(weaknesses.titles, [`Read ${BLACK}`]);
});

test('a replay is refused if the last search still finds something', async (t) => {
  const { root, race } = await stuffed(t);
  const { data } = makeShareable(root, race.id);
  const known = { people: ['Private Person'], parts: [], files: ['src/greet.js'], folders: [root], ids: [race.id], branches: ['bestoftree/x/y'], folder: 'shop' };
  assert.deepEqual(leftovers(data, known), []);
  for (const [bad, kind] of [['ask Private Person', 'personal name'], ['src/greet.js', 'file name'], [SECRETS.github, 'key'], ['on bestoftree/x/y', 'branch name'], ['at 2030-01-01T10:00:00Z', 'date and time']]) {
    assert.ok(leftovers({ ...data, extra: { deep: [bad] } }, known).includes(kind), bad);
  }
});

test('an unfinished race cannot be shared', async (t) => {
  const root = makeProject(t);
  const race = await startRace({ cwd: root, task: 'x', rivals: TRIO, test: '' });
  assert.throws(() => makeShareable(root, race.id), /not finished/);
  await finishRace(root, race.id);
  assert.throws(() => makeShareable(root, race.id), /nothing to reveal/);
  assert.equal(sh(root, 'status', '--porcelain'), '');
});

test('the command makes one file, previews it, and leaves nothing in it to find', async (t) => {
  const { root, race } = await stuffed(t);
  const run = (args, input) => spawnSync('node', [CLI, 'replay', race.id, '--no-open', ...args], { cwd: root, input, encoding: 'utf8' });
  const made = JSON.parse(run([]).stdout);
  const { pid } = JSON.parse(fs.readFileSync(path.join(race.folder, 'preview.json'), 'utf8'));
  t.after(() => process.kill(pid));
  const html = fs.readFileSync(made.file, 'utf8');
  const inside = /id="data">([\s\S]*?)<\/script>/.exec(html)[1];
  for (const [kind, secret] of Object.entries(SECRETS)) assert.ok(!inside.includes(secret), kind);
  assert.ok(!html.includes(root) && !html.includes(race.id));
  assert.match(html, /"mode":"replay"/);
  assert.doesNotMatch(inside, /"review"/, 'the checklist is for you alone');
  assert.equal(made.weaknesses.titles.length, 1);

  const page = await (await fetch(made.preview.url)).text();
  assert.match(page, /"mode":"preview".*"review":\{/s);
  const saved = await fetch(`${made.preview.url}replay`);
  assert.equal(saved.headers.get('content-disposition'), 'attachment');
  assert.equal(await saved.text(), html, 'what you save is what you previewed');

  const again = JSON.parse(run(['--hide'], 'minimalist knows\n').stdout);
  assert.equal(again.preview.url, made.preview.url);
  assert.ok(!(await (await fetch(`${made.preview.url}replay`)).text()).includes('minimalist knows'));
  assert.equal(sh(root, 'status', '--porcelain'), '', 'and your project stays as it was');
});

test('a refused replay leaves no older one lying around', async (t) => {
  const { root, race } = await stuffed(t);
  const run = () => spawnSync('node', [CLI, 'replay', race.id, '--no-open'], { cwd: root, encoding: 'utf8' });
  const { file } = JSON.parse(run().stdout);
  const { pid } = JSON.parse(fs.readFileSync(path.join(race.folder, 'preview.json'), 'utf8'));
  t.after(() => process.kill(pid));
  assert.ok(fs.existsSync(file));
  // Colours aren't sentences, so nothing cleans them. The last search still looks.
  const raceFile = path.join(race.folder, 'race.json');
  const stored = JSON.parse(fs.readFileSync(raceFile, 'utf8'));
  stored.rivals[0].color = stored.rivals[0].branch;
  fs.writeFileSync(raceFile, JSON.stringify(stored));
  const refused = run();
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /was not made, because something private was still in it/);
  assert.ok(!fs.existsSync(file));
});

test('a rival you made up is pointed out, and its short name is gone', async (t) => {
  const { root, race } = await stuffed(t);
  const file = path.join(race.folder, 'race.json');
  const swap = (name) => fs.writeFileSync(path.join(race.folder, name), fs.readFileSync(path.join(race.folder, name), 'utf8').replaceAll('paranoid', 'acme-auditor').replaceAll('Paranoid', 'Acme Auditor'));
  for (const name of fs.readdirSync(race.folder).filter((f) => /\.jsonl?$/.test(f))) swap(name);
  const stored = JSON.parse(fs.readFileSync(file, 'utf8'));
  Object.assign(stored.rivals.find((r) => r.id === 'acme-auditor'), { from: 'you', sign: 'coin', belief: 'Acme comes first.' });
  fs.writeFileSync(file, JSON.stringify(stored));
  const { data, check } = makeShareable(root, race.id, { hide: ['Acme'] });
  assert.ok(!/acme/i.test(JSON.stringify(data)));
  assert.deepEqual(data.rivals.find((r) => r.sign), { id: 'added-1', color: data.rivals.find((r) => r.sign).color, sign: 'coin', name: `The ${BLACK} Auditor`, belief: `${BLACK} comes first.` });
  assert.deepEqual(check.filter((c) => c.kind === 'rival you added').map((c) => c.sentence), [`${BLACK} comes first.`]);
  assert.ok(data.results['added-1'] && data.map[0].cells['added-1'].decision === 'added-1#1');
});
