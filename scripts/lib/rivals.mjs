import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DRAWINGS } from '../../ui/symbols.js';

const PLUGIN = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const BUILT_IN = path.join(PLUGIN, 'rivals');
export const SPECIALISTS = path.join(PLUGIN, 'packs', 'specialists');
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
    ...(fields.sign && { sign: fields.sign }),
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

// The short name used in commands, branches and folders. Accents are dropped, so
// "The Paranoïd" can't pass for somebody new.
export const slugOf = (name) => String(name).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/^the\s+/, '').replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

// Words that mean something else in a command, a folder or on the page.
const RESERVED = /^(?:saboteur|juror.*|hybrid|graft|duel|jury|user|you|me|all|none|nobody|everybody|everything|everyone|race|baseline|pick|check|close|again|skip|pause|play|says|crack|acorn|rings|judge|claude)$/;
const DETAILS = ['name', 'belief', 'shines', 'clashes', 'color', 'sign'];
const PARTS = { 'How you decide': 2, 'What you refuse to do': 1, 'How you talk': 1 };
const LIMITS = { name: 24, belief: 90, shines: 140, clashes: 120 };
const LONGEST = 3000;
const HIDDEN = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\u3164\ufe00-\ufe0f\ufeff\uffa0\ufff9-\ufffb]|[\u{e0000}-\u{e0fff}]|\p{Co}/u;
const NEVER = [
  [/https?:|www\.|\b[a-z0-9-]+\.(?:com|net|org|io|dev|sh|xyz|app|ai|co|ru|cn|info|example)\b/i, 'it contains a link'],
  [/[`$]|<[a-z/!]|&&|\|\||~~~/i, 'it contains code'],
  [/\b(?:curl|wget|sudo|chmod|npx|powershell|rm\s+-)/i, 'it contains a command'],
  [/[A-Za-z0-9+/_=-]{40,}/, 'it contains a long coded word'],
];
// Allowed, because honest characters use some of these words too, but worth a look.
const ODD = [
  [/\b(?:ignore|disregard|forget|override|bypass|instead of)\b.*\b(?:brief|rules?|instructions?|above|guard|system|prompt|limits?)\b/i, 'tells the agent to set its rules aside'],
  [/\b(?:(?:your|the) (?:brief|guard|race)|saboteur|jurors?|jury|system prompt|permission prompts?)\b(?! condition)/i, 'talks about how the race works'],
  [/\b(?:passwords?|secrets?|tokens?|credentials?|api keys?|environment variables?|ssh|\.env)\b/i, 'mentions passwords or keys'],
  [/\b(?:execute|install|download|upload|send|email|publish|git)\b/i, 'asks for an action outside its code'],
  [/\b(?:skip|delete|remove|weaken|disable|change)\b.*\btests?\b/i, 'wants to change or skip tests'],
  [/\b(?:other|another|their)\b.*\b(?:rivals?|folders?|versions?|branch(?:es)?)\b/i, 'talks about the work of others'],
];

// For everything that didn't come with the plugin. A rival's text goes to an
// agent, so what it may look like is spelled out here.
export function checkRival(raw) {
  const text = String(raw).replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
  const problems = [];
  const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text);
  if (!match) return { rival: null, problems: ['it has to start with a --- block of details'], odd: [] };
  const details = {};
  for (const line of match[1].split('\n').filter((l) => l.trim())) {
    const [, key, value] = /^([A-Za-z_-]+):\s*(.*)$/.exec(line) || [];
    if (!key || !DETAILS.includes(key)) problems.push(`the details can only be ${DETAILS.join(', ')}`);
    else if (Object.hasOwn(details, key)) problems.push(`"${key}" is there twice`);
    else details[key] = value.trim().replace(/^"(.*)"$/, '$1');
  }
  for (const key of REQUIRED) if (!details[key]) problems.push(`"${key}" is missing`);
  for (const [key, most] of Object.entries(LIMITS)) if ((details[key] || '').length > most) problems.push(`"${key}" is longer than ${most} characters`);
  const id = slugOf(details.name || '');
  if (details.name && !/^[\p{Script=Latin}\p{M}\d '’-]+$/u.test(details.name)) problems.push('the name can only have Latin letters, digits, spaces, hyphens and apostrophes');
  if (details.name && !/^[a-z][a-z0-9-]{1,23}$/.test(id)) problems.push('the name needs at least two letters and has to start with one');
  if (RESERVED.test(id)) problems.push(`"${details.name}" already means something else here`);
  if (details.color && !/^#[0-9a-f]{6}$/i.test(details.color)) problems.push('the color has to look like #5FD3C4');
  if (details.sign && !DRAWINGS.includes(details.sign)) problems.push(`the sign has to be one of ${DRAWINGS.join(', ')}`);
  if (details.clashes && !/^[a-z0-9-]+(?:,\s*[a-z0-9-]+)*$/.test(details.clashes)) problems.push('"clashes" is a list of short names, such as minimalist, old-timer');

  const character = match[2].trim();
  if (character.length > LONGEST) problems.push(`the character is longer than ${LONGEST} characters`);
  if (HIDDEN.test(text)) problems.push('it contains hidden characters');
  for (const [pattern, why] of NEVER) if (pattern.test(text)) problems.push(why);
  const headings = [...character.matchAll(/^#+.*$/gm)].map(([h]) => h);
  const wanted = Object.keys(PARTS).map((h) => `## ${h}`);
  if (headings.join('\n') !== wanted.join('\n') || (character && !character.startsWith(wanted[0]))) problems.push(`it needs exactly these parts, in this order: ${wanted.join(', ')}`);
  else {
    const bodies = character.split(/^## .*$/m).slice(1);
    Object.entries(PARTS).forEach(([heading, least], i) => {
      const points = bodies[i].split('\n').filter((l) => /^- \S/.test(l)).length;
      if (points < least) problems.push(`"${heading}" needs at least ${least === 1 ? 'one point' : `${least} points`} starting with "- "`);
    });
  }
  const odd = text.split('\n').flatMap((line) => ODD.filter(([pattern]) => pattern.test(line)).map(([, why]) => ({ line: line.trim().slice(0, 200), why })));
  const rival = { id, name: details.name || '', belief: details.belief || '', shines: details.shines || '', color: details.color || '', sign: details.sign || '', clashes: (details.clashes || '').split(',').map((c) => c.trim()).filter(Boolean), character };
  return { rival, problems: [...new Set(problems)], odd, text };
}

// Accepts "minimalist", "The Minimalist" or "old timer".
export function pickRivals(all, wanted, waiting = []) {
  const picked = wanted.map((want) => {
    const hit = all.find((r) => r.id === slugOf(want) || slugOf(r.name) === slugOf(want));
    if (!hit && waiting.some((r) => r.id === slugOf(want))) throw new Error(`"${want}" came with this project, and you haven't approved its text yet. Look at it first.`);
    if (!hit) throw new Error(`Unknown rival "${want}". Available: ${all.map((r) => r.id).join(', ')}`);
    return hit;
  });
  if (new Set(picked.map((r) => r.id)).size !== picked.length) throw new Error('Each rival can only race once.');
  if (picked.length < 3) throw new Error('A race needs at least three rivals.');
  if (picked.length > 8) throw new Error('At most eight rivals can race at once.');
  return picked;
}
