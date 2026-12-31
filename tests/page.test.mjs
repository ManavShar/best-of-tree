import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { makeProject, write, TRIO } from './helpers.mjs';
import { startRace, finishRace, saveMap, chooseVersion, cleanRace, appendEvent } from '../scripts/lib/race.mjs';
import { logNotes } from '../scripts/lib/notes.mjs';
import { startJury, readBench, reachVerdict } from '../scripts/lib/jury.mjs';
import { buildView, isOver } from '../scripts/lib/view.mjs';
import { renderPage, servePage, readDemo, openerFor, canOpen } from '../scripts/lib/page.mjs';
import { watchRace, savePage } from '../scripts/lib/watch.mjs';
import { stateAt, nowLine, pace, forkTree, layout, headline } from '../ui/model.js';

const HOSTILE = '</script><script>alert(1)</script><img src=x onerror=alert(2)> \u2028 {{DATA}}';

async function raced(t, { task = 'price an order' } = {}) {
  const root = makeProject(t);
  const race = await startRace({ cwd: root, task, rivals: TRIO, test: '' });
  for (const [id, choice] of [['minimalist', 'a cookie'], ['paranoid', 'a database'], ['speedrunner', 'A cookie!']]) {
    const tree = race.rivals.find((r) => r.id === id).tree;
    write(tree, 'src/price.js', `export const SECRETCODE = '${id}';\n`);
    logNotes(root, race.id, id, [{ type: 'stage', stage: 'done' }, { type: 'decision', question: 'Where is it stored?', choice, why: `see ${tree}/src/price.js:1`, file: `${tree}/src/price.js:1` }, { type: 'say', text: `${id} says ${HOSTILE}` }]);
  }
  await finishRace(root, race.id);
  return { root, race };
}
const get = (url, headers = {}, method = 'GET') => new Promise((resolve, reject) => {
  const { hostname, port, pathname } = new URL(url);
  http.request({ hostname, port, path: pathname, method, headers }, (res) => {
    let body = '';
    res.on('data', (c) => { body += c; });
    res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
  }).on('error', reject).end();
});

test('the page gets no code and no folder names', async (t) => {
  const { root, race } = await raced(t);
  const text = JSON.stringify(buildView(root, race.id));
  assert.doesNotMatch(text, /SECRETCODE/);
  assert.ok(!text.includes(root) && !text.includes('.best-of-tree/races'), 'no paths');
  assert.match(text, /"file":"src\/price\.js:1"/, 'but the useful end of a path stays');
});

test('nothing a juror says shows before both have decided', async (t) => {
  const { root, race } = await raced(t);
  startJury(root, race.id);
  const letters = (juror) => Object.keys(readBench(race.folder)[juror].letters).join(',');
  const serve = (juror) => logNotes(root, race.id, juror, [{ type: 'point', version: 'A', side: 'for', point: 'LEAK', cite: 'tests' }, { type: 'say', text: `LEAK from ${juror} about something` }, { type: 'verdict', ranking: letters(juror), margin: 'clear', why: 'LEAK' }]);
  serve('juror-1');
  let view = buildView(root, race.id);
  assert.doesNotMatch(JSON.stringify(view), /LEAK/);
  assert.deepEqual(stateAt(view, view.events.length).decided, [1], 'only that one of them is done');
  serve('juror-2');
  reachVerdict(root, race.id);
  view = buildView(root, race.id);
  assert.match(JSON.stringify(view), /LEAK/);
});

test('hostile text can never become part of the page’s code', async (t) => {
  const { root, race } = await raced(t, { task: `make ${HOSTILE}` });
  const view = buildView(root, race.id);
  const { html, csp } = renderPage(view, { mode: 'saved' });
  assert.equal(html.match(/<script/g).length, 2, 'only the two scripts of the page itself');
  assert.equal(html.match(/<\/script>/g).length, 2);
  assert.doesNotMatch(html, /<img/);
  const data = JSON.parse(/<script type="application\/json" id="data">([\s\S]*?)<\/script>/.exec(html)[1]);
  assert.deepEqual(data.view, JSON.parse(JSON.stringify(view).replace(/\u2028/g, ' ')));
  assert.match(csp, /default-src 'none'.*connect-src 'none'/);
  assert.doesNotMatch(csp, /unsafe/);
  assert.doesNotMatch(html.replace(/http:\/\/www\.w3\.org\/2000\/svg/g, '').replace("href: 'https://github.com/ManavShar/best-of-tree'", '').replace(/"view":[\s\S]*?<\/script>/, ''), /https?:\/\/(?!127)/, 'nothing comes from the internet');
});

test('only this computer, with the secret address, can read the page', async (t) => {
  const { root, race } = await raced(t);
  const server = await servePage(() => ({ view: buildView(root, race.id), over: false }));
  t.after(server.end);
  const { port } = new URL(server.url);
  const good = await get(server.url);
  assert.equal(good.status, 200);
  assert.match(good.headers['content-security-policy'], /frame-ancestors 'none'/);
  assert.equal(JSON.parse((await get(`${server.url}state`)).body).id, race.id);
  assert.equal((await get(`http://127.0.0.1:${port}/`)).status, 404);
  assert.equal((await get(`http://127.0.0.1:${port}/wrong-secret/state`)).status, 404);
  assert.equal((await get(`${server.url}../../etc/passwd`)).status, 404);
  for (const headers of [{ host: `evil.example:${port}` }, { host: 'evil.example' }, { origin: 'https://evil.example' }, { origin: 'null' }, { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'cors' }]) {
    assert.equal((await get(`${server.url}state`, headers)).status, 403, JSON.stringify(headers));
  }
  for (const method of ['POST', 'PUT', 'DELETE']) assert.equal((await get(server.url, {}, method)).status, 405, 'it can only show things');
});

test('the server ends by itself when nobody is watching', async (t) => {
  let ended = false;
  const server = await servePage(() => ({ view: readDemo(), over: true }), { overMs: 60, onEnd: () => { ended = true; } });
  t.after(() => ended || server.end());
  await get(server.url);
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(ended, true);
  await assert.rejects(get(server.url));
});

test('watching works in the background, once per race, and stops with the clean-up', async (t) => {
  const { root, race } = await raced(t);
  const first = await watchRace(root, race.id, { open: false });
  assert.equal((await get(first.url)).status, 200);
  assert.equal((await watchRace(root, race.id, { open: false })).url, first.url);
  cleanRace(root, race.id);
  await new Promise((r) => setTimeout(r, 200));
  await assert.rejects(get(first.url));
});

test('a finished race is saved as one file', async (t) => {
  const { root, race } = await raced(t);
  const html = fs.readFileSync(savePage(root, race.id), 'utf8');
  assert.match(html, /"mode":"saved"/);
  assert.match(html, /font\/woff2;base64/);
  assert.doesNotMatch(html, /^(import|export) /m);
});

test('a browser is only opened where somebody can see it', () => {
  assert.equal(canOpen({}, 'darwin'), true);
  assert.equal(canOpen({}, 'linux'), false);
  assert.equal(canOpen({ DISPLAY: ':0' }, 'linux'), true);
  for (const env of [{ CLAUDE_CODE_REMOTE: 'true' }, { SSH_CONNECTION: 'x' }, { CI: '1' }]) assert.equal(canOpen({ ...env, DISPLAY: ':0' }, 'darwin'), false);
  assert.deepEqual(openerFor('win32', 'http://x'), ['rundll32', ['url.dll,FileProtocolHandler', 'http://x']]);
});

test('the race is over once the user has chosen', async (t) => {
  const { root, race } = await raced(t);
  assert.equal(isOver(buildView(root, race.id)), false);
  chooseVersion(root, race.id, 'none');
  assert.equal(isOver(buildView(root, race.id)), true);
});

test('rivals who chose the same travel together until they differ', async (t) => {
  const { root, race } = await raced(t);
  saveMap(root, race.id, [{ question: 'Where is it stored?', result: 'split', cells: { minimalist: { decision: 'minimalist#1', label: 'a cookie' }, paranoid: { decision: 'paranoid#1', label: 'a database' }, speedrunner: { decision: 'speedrunner#1', label: 'Cookie.' } } }]);
  const { levels, order } = forkTree(buildView(root, race.id).map, TRIO);
  assert.deepEqual(levels[0].bundles, [['minimalist', 'speedrunner'], ['paranoid']]);
  assert.deepEqual(order, ['minimalist', 'speedrunner', 'paranoid']);
});

test('silence is never drawn as agreement', () => {
  const view = readDemo();
  const row = view.map.find((r) => r.result === 'agree');
  const label = () => layout(stateAt(view, view.events.length), { width: 1360, height: 575, up: true }).nodes.find((n) => n.kind === 'shared').label;
  for (const id of ['minimalist', 'paranoid', 'architect']) row.cells[id] = { decision: `${id}#1`, label: 'cart is emptied' };
  assert.equal(label(), 'cart is emptied');
  delete row.cells.paranoid;
  assert.equal(label(), 'cart is emptied (2 of 3 said so)');
});

test('at every moment of the demo there is something true to say and a place for everything', () => {
  const view = readDemo();
  assert.equal(pace(view).length, view.events.length);
  const seconds = pace(view).reduce((a, b) => a + b, 0) / 1000;
  assert.ok(seconds > 35 && seconds < 90, `the demo takes ${seconds} seconds`);
  for (let count = 0; count <= view.events.length; count += 1) {
    const state = stateAt(view, count);
    assert.ok(nowLine(view, state).length > 10);
    const judged = view.events.slice(0, count).some((e) => e.type === 'verdict');
    assert.equal(state.rivals.some((r) => r.pick || r.out), judged, 'no spoilers');
    for (const up of [true, false]) {
      for (const [width, height] of [[1360, 575], [700, 500], [380, 400]]) {
        const scene = layout(state, { width, height, up, lines: up ? 'curve' : 'metro' });
        for (const p of [...scene.nodes, ...scene.strands.map((s) => s.tip), ...scene.strands.flatMap((s) => s.samples)]) {
          assert.ok(p.x >= 0 && p.x <= scene.W && p.y >= 0 && p.y <= scene.H, `inside the picture at step ${count}`);
        }
      }
    }
  }
});

test('races recorded before the page existed still get their map', async (t) => {
  const { root, race } = await raced(t);
  fs.writeFileSync(path.join(race.folder, 'map.json'), '[]');
  appendEvent(race.folder, { type: 'choice', rival: null });
  assert.deepEqual(buildView(root, race.id).events.slice(-2).map((e) => e.type), ['map', 'choice']);
});

test('a long task keeps its details out of the title', () => {
  assert.equal(headline('Import a price list\n\nClarified by the user: from a CSV file'), 'Import a price list');
  assert.match(renderPage({ ...readDemo(), task: 'Import a <list>\nwith details' }, { mode: 'saved' }).html, /<title>Import a &#60;list&#62; \| Best of Tree<\/title>/);
});
