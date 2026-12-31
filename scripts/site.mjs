#!/usr/bin/env node
// Builds the public page: node scripts/site.mjs <folder>
// Everything is put into the files, so the page never loads from elsewhere.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { renderPage, readDemo } from './lib/page.mjs';
import { loadRivals, SPECIALISTS } from './lib/rivals.mjs';
import { drawingOf } from '../ui/symbols.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (...file) => fs.readFileSync(path.join(ROOT, ...file), 'utf8');
const safe = (text) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const sign = (name) => `<svg class="sign" viewBox="0 0 24 24" aria-hidden="true">${drawingOf(name)}</svg>`;

export function buildSite() {
  const wanted = /caprasimo|alegreya/;
  const fonts = read('ui', 'fonts.css').split('\n').filter((line) => wanted.test(line)).join('\n').replace(/url\(fonts\/([\w-]+\.woff2)\)/g, (_, file) => `url(data:font/woff2;base64,${fs.readFileSync(path.join(ROOT, 'ui', 'fonts', file)).toString('base64')})`);
  const cast = [...loadRivals(), ...loadRivals(SPECIALISTS)].map((r) => {
    const [, line] = /^- "(.+)"$/m.exec(r.character);
    return `<li style="--c:${r.color}"><span class="badge">${sign(r.sign || r.id)}</span><div><h3>${safe(r.name)}</h3><p>${safe(r.belief)}</p><q>${safe(line)}</q></div></li>`;
  }).join('');
  const script = read('site', 'copy.js');
  const parts = {
    ADDRESS: 'https://manavshar.github.io/best-of-tree/',
    FONTS: fonts,
    STYLE: read('site', 'style.css'),
    CAST: cast,
    COST: read('site', 'cost.html').trim(),
    NOT_YET: read('site', 'not-yet.html').trim(),
    SCRIPT: script,
    SCRIPT_HASH: crypto.createHash('sha256').update(script).digest('base64'),
  };
  const page = read('site', 'index.html').replace(/\{\{SIGN ([\w-]+)\}\}/g, (_, name) => sign(name)).replace(/\{\{([A-Z_]+)\}\}/g, (all, key) => parts[key] ?? all);
  return { 'index.html': page, 'race.html': renderPage(readDemo(), { mode: 'replay' }).html };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = path.resolve(process.argv[2] || '_site');
  fs.mkdirSync(out, { recursive: true });
  for (const [name, text] of Object.entries(buildSite())) fs.writeFileSync(path.join(out, name), text);
  for (const [from, to] of [['docs/hybrid.webp', 'race.webp'], ['site/card.png', 'card.png'], ['.claude-plugin/icon.png', 'icon.png']]) fs.copyFileSync(path.join(ROOT, from), path.join(out, to));
  console.log(`Built in ${out}`);
}
