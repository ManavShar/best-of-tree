import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BUILT_IN = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'rivals');
const REQUIRED = ['name', 'belief', 'shines'];

export function parseRival(id, text) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(text);
  if (!match) throw new Error(`${id}: a rival file starts with a --- block of details`);
  const fields = {};
  for (const line of match[1].split(/\r?\n/)) {
    const pair = /^([a-z]+):\s*(.*)$/.exec(line);
    if (pair) fields[pair[1]] = pair[2].trim().replace(/^"(.*)"$/, '$1');
  }
  for (const key of REQUIRED) if (!fields[key]) throw new Error(`${id}: missing "${key}"`);
  return {
    id,
    name: fields.name,
    belief: fields.belief,
    shines: fields.shines,
    color: fields.color || '#999999',
    clashes: (fields.clashes || '').split(',').map((s) => s.trim()).filter(Boolean),
    character: match[2].trim(),
  };
}

export function loadRivals(dir = BUILT_IN) {
  return fs
    .readdirSync(dir)
    .filter((file) => /^[a-z][a-z0-9-]*\.md$/.test(file))
    .sort()
    .map((file) => parseRival(file.slice(0, -3), fs.readFileSync(path.join(dir, file), 'utf8')));
}

// Accepts "minimalist", "The Minimalist" or "old timer".
export function pickRivals(all, wanted) {
  const slug = (s) => s.toLowerCase().replace(/^the\s+/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const picked = wanted.map((want) => {
    const hit = all.find((r) => r.id === slug(want) || slug(r.name) === slug(want));
    if (!hit) throw new Error(`Unknown rival "${want}". Available: ${all.map((r) => r.id).join(', ')}`);
    return hit;
  });
  if (new Set(picked.map((r) => r.id)).size !== picked.length) throw new Error('Each rival can only race once.');
  if (picked.length < 3) throw new Error('A race needs at least three rivals.');
  return picked;
}
