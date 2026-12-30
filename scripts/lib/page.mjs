// Builds the race page, and serves it to this computer only.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const UI = path.join(HERE, '..', '..', 'ui');
const DEMO = path.join(HERE, '..', '..', 'demo', 'race.json');
const SCRIPTS = ['model.js', 'symbols.js', 'looks.js', 'poster.js', 'app.js'];

const read = (name) => fs.readFileSync(path.join(UI, name), 'utf8');
export const readDemo = () => JSON.parse(fs.readFileSync(DEMO, 'utf8'));

// One file with everything in it. The scripts are plain modules, joined by
// dropping the lines that connect them, so there is no build step. The modes are
// live, saved (your own finished race), replay (for anyone) and preview (a replay
// with a checklist beside it).
export function renderPage(view, { mode, review }) {
  const nonce = crypto.randomBytes(16).toString('base64');
  const script = SCRIPTS.map((name) => read(name).replace(/^import [^;]*;\n/gm, '').replace(/^export /gm, '')).join('\n');
  const fonts = read('fonts.css').replace(/url\(fonts\/([\w-]+\.woff2)\)/g, (_, file) => `url(data:font/woff2;base64,${fs.readFileSync(path.join(UI, 'fonts', file)).toString('base64')})`);
  const parts = {
    NONCE: nonce,
    TITLE: `${view.task.trim().split('\n')[0].replace(/\s+/g, ' ').slice(0, 60)} | Best of Tree`.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`),
    CSP: `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; font-src data:; img-src data:; connect-src ${mode === 'live' ? "'self'" : "'none'"}; base-uri 'none'; form-action 'none'`,
    STYLE: `${fonts}\n${read('style.css')}`,
    SCRIPT: script,
    // "<" could end the script block early, so it never appears in the data.
    DATA: JSON.stringify({ mode, view, review }).replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, ' '),
  };
  const html = read('page.html').replace(/\{\{([A-Z]+)\}\}/g, (all, key) => parts[key] ?? all);
  return { html, csp: parts.CSP };
}

// The idea of checking both headers is adapted from ECC (MIT, Affaan Mustafa).
// Without it, another website could point its own name at this computer and
// read the page.
export function isLocal(req, port) {
  const allowed = [`127.0.0.1:${port}`, `localhost:${port}`];
  if (!allowed.includes(String(req.headers.host).toLowerCase())) return false;
  const { origin } = req.headers;
  if (origin && !allowed.some((host) => origin.toLowerCase() === `http://${host}`)) return false;
  return !['cross-site', 'same-site'].includes(req.headers['sec-fetch-site']) || req.headers['sec-fetch-mode'] === 'navigate';
}

const MINUTE = 60_000;

// `source` returns { view, over }, and for a preview also { review, replay }. The
// server ends by itself once nobody asks.
export async function servePage(source, { mode = 'live', idleMs = 60 * MINUTE, overMs = 5 * MINUTE, onEnd = () => {} } = {}) {
  const token = crypto.randomBytes(18).toString('base64url');
  let seen = Date.now();
  let over = false;
  const server = http.createServer((req, res) => {
    const { port } = server.address();
    const send = (status, type, body, more = {}) => {
      res.writeHead(status, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY', 'cross-origin-resource-policy': 'same-origin', ...more });
      res.end(req.method === 'HEAD' ? undefined : body);
    };
    if (!isLocal(req, port)) return send(403, 'text/plain', 'Not from here.');
    if (!['GET', 'HEAD'].includes(req.method)) return send(405, 'text/plain', 'This page only shows things.');
    const { pathname } = new URL(req.url, 'http://localhost');
    if (![`/${token}/`, `/${token}/state`, `/${token}/replay`].includes(pathname)) return send(404, 'text/plain', 'Nothing here.');
    seen = Date.now();
    try {
      const now = source();
      over = now.over;
      if (pathname.endsWith('/state')) return send(200, 'application/json', JSON.stringify(now.view));
      if (pathname.endsWith('/replay')) return now.replay ? send(200, 'text/html', now.replay, { 'content-disposition': 'attachment' }) : send(404, 'text/plain', 'Nothing here.');
      const { html, csp } = renderPage(now.view, { mode, review: now.review });
      return send(200, 'text/html', html, { 'content-security-policy': `${csp}; frame-ancestors 'none'` });
    } catch {
      return send(500, 'text/plain', 'The race could not be read.');
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const timer = setInterval(() => {
    if (Date.now() - seen > (over ? overMs : idleMs)) end();
  }, Math.min(5000, overMs));
  function end() {
    clearInterval(timer);
    server.close();
    server.closeAllConnections();
    onEnd();
  }
  return { url: `http://127.0.0.1:${server.address().port}/${token}/`, end };
}

// Opening a page is pointless where nobody sits in front of the screen.
export function canOpen(env = process.env, platform = process.platform) {
  if (env.CLAUDE_CODE_REMOTE || env.SSH_CONNECTION || env.CI) return false;
  return platform === 'darwin' || platform === 'win32' || Boolean(env.DISPLAY || env.WAYLAND_DISPLAY);
}
export function openerFor(platform, url) {
  if (platform === 'darwin') return ['open', [url]];
  if (platform === 'win32') return ['rundll32', ['url.dll,FileProtocolHandler', url]];
  return ['xdg-open', [url]];
}
export function openPage(url) {
  if (!canOpen()) return false;
  const [command, args] = openerFor(process.platform, url);
  const child = spawn(command, args, { detached: true, stdio: 'ignore' });
  child.on('error', () => {});
  child.unref();
  return true;
}

// Starts the server as a program of its own, so it outlives this command.
export async function startServer(args, cwd) {
  const child = spawn(process.execPath, [path.join(HERE, '..', 'serve.mjs'), ...args], { cwd, detached: true, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
  const url = await new Promise((resolve, reject) => {
    const late = setTimeout(() => reject(new Error('The page did not start.')), 10_000);
    child.once('error', reject);
    child.once('exit', () => reject(new Error('The page did not start.')));
    child.stdout.once('data', (chunk) => {
      clearTimeout(late);
      resolve(String(chunk).trim());
    });
  });
  child.stdout.destroy();
  child.unref();
  return url;
}
