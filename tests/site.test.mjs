import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { buildSite } from '../scripts/site.mjs';

test('the public page is complete and loads nothing from elsewhere', () => {
  const { 'index.html': page, 'race.html': race } = buildSite();
  assert.doesNotMatch(page, /\{\{|undefined|NaN/);
  for (const html of [page, race]) assert.doesNotMatch(html.replace(/<meta [^>]*>/g, ''), /(?:src|srcset)="(?:https?:)?\/\/|url\(["']?(?:https?:)?\/\//, 'nothing from another address');
  const [, script] = /<script>([\s\S]*?)<\/script>/.exec(page);
  assert.ok(page.includes(`script-src 'sha256-${crypto.createHash('sha256').update(script).digest('base64')}'`), 'only our own script may run');
  assert.equal(page.match(/<li style="--c:/g).length, 12);
  assert.match(race, /"mode":"replay"/);
});

test('every link inside the repository leads somewhere', () => {
  const pages = ['README.md', 'CONTRIBUTING.md', 'SECURITY.md', 'CHANGELOG.md', 'THIRD_PARTY_NOTICES.md', ...fs.readdirSync('docs').filter((f) => f.endsWith('.md')).map((f) => `docs/${f}`)];
  const anchors = (file) => [...fs.readFileSync(file, 'utf8').matchAll(/^#+ (.+)$/gm)].map(([, h]) => h.toLowerCase().replace(/[^\p{L}\p{N} -]/gu, '').replaceAll(' ', '-'));
  const check = (from, link) => {
    const [file, anchor] = link.split('#');
    const target = file ? path.join(path.dirname(from), file) : from;
    assert.ok(fs.existsSync(target), `${from}: ${link}`);
    if (anchor && target.endsWith('.md')) assert.ok(anchors(target).includes(anchor), `${from}: ${link}`);
  };
  for (const page of pages) for (const [, link] of fs.readFileSync(page, 'utf8').matchAll(/\]\(([^)\s]+)\)/g)) if (!/^https?:/.test(link)) check(page, link);
  // Links from the public page into the repository.
  for (const [, link] of fs.readFileSync('site/index.html', 'utf8').matchAll(/best-of-tree\/blob\/main\/([^"]+)"/g)) check('README.md', link);
});
