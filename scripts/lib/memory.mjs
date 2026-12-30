// What rivals remember in this project. Nothing here is a summary: a memory is
// the list of times something really broke, worked out from the races each time
// it is needed. The one file kept is what the user has forgotten or imported.
//
// Confidence that rises and falls with evidence is an idea borrowed from ECC's
// continuous learning (MIT, Affaan Mustafa).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { HOME } from './project.mjs';
import { hideHome, listRaces, loadRace, readEvents, readJson, writeJson } from './race.mjs';
import { readSabotage } from './sabotage.mjs';
import { readVerdictFile } from './jury.mjs';
import { clean } from './notes.mjs';

// The Saboteur sorts each attack into one of these, so that a coupon worth minus
// five dollars and minus six pens turn into one lesson.
export const KINDS = {
  negative: 'negative or zero numbers',
  missing: 'missing or empty input',
  type: 'the wrong type of input',
  huge: 'very large input',
  text: 'unusual text',
  twice: 'doing it twice',
  together: 'two things at once',
  order: 'steps in an unexpected order',
  changed: 'something that changed in the meantime',
  saved: 'saving and loading',
  time: 'dates and times',
  rounding: 'rounding and small fractions',
  access: 'getting what belongs to somebody else',
  before: 'something that used to work',
  other: 'something else',
};
const LEARNED = 3;
const MOST = { own: 4, shared: 3, examples: 2, tricks: 4 };

const storeFile = (root) => path.join(root, HOME, 'memory.json');
// There may not have been a race yet, and this must never end up in a commit.
const saveStore = (root, store) => {
  hideHome(root);
  writeJson(storeFile(root), store);
};
const readStore = (root) => ({ forgotten: [], imported: [], ...(fs.existsSync(storeFile(root)) ? readJson(storeFile(root)) : {}) });

// "Something else" can't be grouped, so each of those stands alone.
const keyOf = (kind, title) => (kind && kind !== 'other' && KINDS[kind] ? kind : `other-${crypto.createHash('sha256').update(title.toLowerCase()).digest('hex').slice(0, 6)}`);
const labelOf = (key, title) => KINDS[key] || title;

// Every attack that was run and judged, oldest first.
function evidence(root) {
  const found = [];
  for (const id of listRaces(root, { duels: true })) {
    const folder = path.join(root, HOME, 'races', id);
    const [sabotage, verdict] = [readSabotage(folder), readVerdictFile(folder)];
    if (!sabotage || !verdict) continue;
    const { task, startedAt, rivals, grewFrom } = loadRace(root, id);
    // A hybrid was built by the rival it grew from, so that's whose lesson it is.
    const learner = (rival) => (grewFrom ? grewFrom : rival);
    for (const attack of sabotage.attacks.filter((a) => !a.again)) {
      const thrown = (rival) => verdict.rulings.some((r) => r.attack === attack.name && r.rival === rival && r.ruling === 'dismissed');
      const by = (outcome) => Object.entries(attack.results).filter(([rival, r]) => r.outcome === outcome && !thrown(rival)).map(([rival]) => learner(rival)).filter((r, i, all) => all.indexOf(r) === i);
      const [broke, all] = [by('broke'), by('held')];
      const held = all.filter((r) => !broke.includes(r));
      found.push({ race: id, task, at: startedAt, key: keyOf(attack.kind, attack.title), title: attack.title, expected: attack.expected, broke, held, saw: Object.fromEntries(Object.entries(attack.results).sort(([, a]) => (a.outcome === 'broke' ? 1 : -1)).map(([rival, r]) => [learner(rival), r.saw || ''])), names: Object.fromEntries(rivals.map((r) => [r.id, r.name])) });
    }
  }
  return found;
}

// owner is a rival, or null for a trap that caught several at once.
export function memoriesOf(root) {
  const store = readStore(root);
  const all = evidence(root);
  const memories = new Map();
  const add = (owner, key, title, example, at) => {
    const id = `${owner || 'all'}:${key}`;
    // Forgetting covers what had happened by then. A new break is a new memory.
    if (store.forgotten.some((f) => (f.id === '*' || f.id === id) && f.at > at)) return;
    if (!memories.has(id)) memories.set(id, { id, owner, key, kind: labelOf(key, title), broken: 0, examples: [], last: '' });
    const memory = memories.get(id);
    memory.broken += 1;
    memory.last = at;
    memory.examples.push(example);
  };
  for (const { owner, kind, examples, at } of store.imported) {
    for (const e of examples) add(owner, keyOf(kind, e.title), e.title, { title: e.title, saw: e.saw, imported: true }, at);
  }
  for (const e of all) {
    if (e.broke.length === 1) add(e.broke[0], e.key, e.title, { title: e.title, saw: e.saw[e.broke[0]], race: e.race, task: e.task }, e.at);
    // Whoever fell for it along with others has that on its record as well.
    else if (e.broke.length > 1) add(null, e.key, e.title, { title: e.title, saw: e.saw[e.broke[0]], race: e.race, task: e.task, who: e.broke }, e.at);
  }
  const alsoWith = (m) => (memories.get(`all:${m.key}`)?.examples || []).filter((e) => e.who?.includes(m.owner)).length;
  return [...memories.values()].map((m) => (m.owner ? { ...m, broken: m.broken + alsoWith(m), heldSince: heldInARow(all, m.owner, m.key) } : { ...m, heldSince: null }));
}

// How often a rival has held against this since it was last broken by it.
function heldInARow(all, rival, key) {
  let row = 0;
  for (const e of all) {
    if (e.key !== key) continue;
    if (e.broke.includes(rival)) row = 0;
    else if (e.held.includes(rival)) row += 1;
  }
  return row;
}

const byWeight = (a, b) => b.broken - a.broken || b.last.localeCompare(a.last);
const forBrief = (m, owner) => ({ key: m.key, kind: m.kind, shared: !m.owner, owner, broken: m.broken, imported: m.examples.every((e) => e.imported), examples: m.examples.slice(-MOST.examples).map(({ title, saw }) => ({ title, saw: clean(saw, 140) })) });

// What one rival is reminded of when a race starts: its own mistakes, and the
// traps everybody knows about. Learned ones are left out.
export function remindersFor(root, rival) {
  const all = evidence(root);
  const current = memoriesOf(root).filter((m) => (m.owner === rival || !m.owner) && heldInARow(all, rival, m.key) < LEARNED);
  const own = current.filter((m) => m.owner).sort(byWeight).slice(0, MOST.own);
  const shared = current.filter((m) => !m.owner && !own.some((o) => o.key === m.key)).sort(byWeight).slice(0, MOST.shared);
  return [...own, ...shared].map((m) => forBrief(m, rival));
}

// What has worked here, without saying on whom.
export function tricksOf(root) {
  const expected = Object.fromEntries(evidence(root).map((e) => [`${e.key} ${e.title}`, e.expected]));
  const byKey = new Map();
  for (const m of memoriesOf(root)) {
    if (!KINDS[m.key]) continue;
    const trick = byKey.get(m.key) || { key: m.key, kind: m.kind, broken: 0, last: '', example: null };
    trick.broken += m.broken;
    if (m.last >= trick.last) {
      const { title, saw } = m.examples.at(-1);
      Object.assign(trick, { last: m.last, example: { title, saw: clean(saw, 140), expected: expected[`${m.key} ${title}`] || '' } });
    }
    byKey.set(m.key, trick);
  }
  return [...byKey.values()].sort(byWeight).slice(0, MOST.tricks);
}

// Plain facts about earlier races, for jokes. No reasons: a rival that knew why
// somebody won would start to imitate them.
export function historyFor(root, rival, others) {
  const store = readStore(root);
  const lines = [];
  for (const id of listRaces(root).reverse()) {
    if (lines.length === 3) break;
    const folder = path.join(root, HOME, 'races', id);
    const verdict = readVerdictFile(folder);
    const race = loadRace(root, id);
    if (!verdict || store.forgotten.some((f) => f.id === '*' && f.at > race.startedAt)) continue;
    const name = (r) => (r === rival ? 'you' : race.rivals.find((x) => x.id === r)?.name.replace(/^The /, 'the '));
    const met = race.rivals.filter((r) => others.includes(r.id));
    if (!race.rivals.some((r) => r.id === rival) || !met.length) continue;
    const kept = path.join(folder, 'choice.json');
    const choice = fs.existsSync(kept) ? readJson(kept).rival : null;
    const out = verdict.ruledOut.map((r) => name(r.id)).filter(Boolean);
    lines.push([
      `"${clean(race.task, 90)}":`,
      verdict.recommended ? `the jury picked ${name(verdict.recommended.id)}.` : verdict.split.length ? `the jury was split between ${verdict.split.map(name).join(' and ')}.` : 'the jury picked nobody.',
      out.length ? `Ruled out: ${out.join(' and ')}.` : '',
      choice ? `The user kept ${choice === rival ? 'yours' : `${name(choice)}’s`}.` : '',
    ].filter(Boolean).join(' '));
  }
  return lines;
}

// Lines from recent races, so that a joke isn't told in every one of them.
export function recentJokes(root, exceptId) {
  return listRaces(root, { duels: true }).filter((id) => id !== exceptId).slice(-5).flatMap((id) => readEvents(path.join(root, HOME, 'races', id)).filter((e) => e.type === 'say').map((e) => e.text));
}

export function forget(root, id) {
  const known = memoriesOf(root);
  if (id !== 'everything' && !known.some((m) => m.id === id)) throw new Error(`There is no memory called "${id}". Run "memories" to see them.`);
  const store = readStore(root);
  // Imported ones are deleted outright, so that the same file can be added again.
  store.imported = id === 'everything' ? [] : store.imported.map((m) => ({ ...m, examples: m.examples.filter((e) => `${m.owner || 'all'}:${keyOf(m.kind, e.title)}` !== id) })).filter((m) => m.examples.length);
  store.forgotten.push({ id: id === 'everything' ? '*' : id, at: new Date().toISOString() });
  saveStore(root, store);
  return { forgotten: id === 'everything' ? known.map((m) => m.id) : [id] };
}

// Everything, for the user to read.
export function listMemories(root) {
  const names = Object.assign({}, ...listRaces(root).map((id) => Object.fromEntries(loadRace(root, id).rivals.map((r) => [r.id, r.name]))));
  return memoriesOf(root).sort((a, b) => (a.owner || '~').localeCompare(b.owner || '~') || byWeight(a, b)).map((m) => ({
    id: m.id,
    who: m.owner ? names[m.owner] || m.owner : 'everybody',
    about: m.kind,
    broken: m.broken,
    ...(m.owner && { heldInARowSince: m.heldSince, learned: m.heldSince >= LEARNED }),
    examples: m.examples.slice(-3).map((e) => ({ title: e.title, saw: clean(e.saw, 160), from: e.imported ? 'imported' : e.task })),
  }));
}

const FORMAT = 'best-of-tree memories';

export function exportMemories(root, cleaner) {
  const memories = memoriesOf(root).map((m) => ({
    kind: KINDS[m.key] ? m.key : 'other',
    owner: m.owner,
    examples: m.examples.slice(-3).map((e) => ({ title: cleaner(e.title), saw: cleaner(clean(e.saw, 140)) })),
  }));
  if (!memories.length) throw new Error('There is nothing to export yet.');
  return { format: FORMAT, version: 1, memories };
}

// Agents that run commands will read these words, so only short plain text in
// known places is accepted, and the user sees it before it counts.
const plain = (value, limit) => (typeof value === 'string' ? clean(value.replace(/[`"<>]/g, "'"), limit) : '');
export function readImport(file) {
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) throw new Error(`There is no file at ${file}.`);
  if (fs.statSync(file).size > 200_000) throw new Error('That file is too large to be a list of memories.');
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    throw new Error('That file is not a list of memories.');
  }
  if (data?.format !== FORMAT || !Array.isArray(data.memories)) throw new Error('That file is not a list of memories.');
  const memories = data.memories.slice(0, 60).map((m) => ({
    kind: Object.hasOwn(KINDS, m?.kind) ? m.kind : 'other',
    owner: typeof m?.owner === 'string' && /^[a-z][a-z0-9-]{1,30}$/.test(m.owner) && m.owner !== 'all' ? m.owner : null,
    examples: (Array.isArray(m?.examples) ? m.examples : []).slice(0, 3).map((e) => ({ title: plain(e?.title, 70), saw: plain(e?.saw, 140) })).filter((e) => e.title),
  })).filter((m) => m.examples.length);
  if (!memories.length) throw new Error('There are no memories in that file.');
  return memories;
}

export function importMemories(root, file, { sure, only }) {
  const listed = readImport(file).map((m, i) => ({ number: i + 1, ...m }));
  const wanted = only ? only.split(',').map(Number) : listed.map((m) => m.number);
  const unknown = wanted.filter((n) => !listed.some((m) => m.number === n));
  if (unknown.length) throw new Error(`"--only" takes numbers from 1 to ${listed.length}, such as 1,3.`);
  const memories = listed.filter((m) => wanted.includes(m.number));
  const store = readStore(root);
  const same = (a, b) => a.kind === b.kind && a.owner === b.owner;
  const fresh = memories.map((m) => ({ ...m, examples: m.examples.filter((e) => !store.imported.some((old) => same(old, m) && old.examples.some((x) => x.title === e.title))) })).filter((m) => m.examples.length);
  if (!sure) return { added: false, note: 'Nothing has been added yet.', memories: fresh };
  const at = new Date().toISOString();
  store.imported.push(...fresh.map(({ number, ...m }) => ({ ...m, at })));
  saveStore(root, store);
  return { added: true, memories: fresh };
}
