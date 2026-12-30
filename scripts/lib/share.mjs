// Makes a version of a race that can be shown to strangers. It is built from a
// list of what may go in. Then every sentence is cleaned, and the result is
// searched once more. It still can't know everything that is private to you,
// which is why there is a preview with things to check.
import os from 'node:os';
import path from 'node:path';
import { git, runGit } from './git.mjs';
import { buildView } from './view.mjs';
import { loadRace } from './race.mjs';

export const BLACK = '▇▇▇';

// Several patterns are adapted from ECC (MIT, Affaan Mustafa).
const SECRETS = [
  ['private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g],
  ['address with a password', /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@]*:[^\s/@]+@[^\s"'`)]+/gi],
  ['database address', /\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|redis|rediss|amqps?|mssql|jdbc:[a-z]+):\/\/[^\s"'`)]+/gi],
  ['key', /\b(?:sk|pk|rk|pb)[-_](?:ant-|live_|test_|proj-)?[A-Za-z0-9_-]{16,}/g],
  ['key', /\b(?:gh[oprsu]_|github_pat_|glpat-|sm_|npm_|hf_|AIza|ya29\.|xox[abeoprs]-)[A-Za-z0-9_.-]{10,}/g],
  ['key', /\b(?:AKIA|ASIA)[A-Z0-9]{12,}/g],
  ['token', /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}(?:\.[A-Za-z0-9_-]*)?/g],
  ['token', /\bBearer\s+[A-Za-z0-9._~+/-]{12,}=*/gi],
  // "password: hunter2" but not "the password is checked" or "token = getToken()".
  ['password', /\b[\w-]*(?:password|passwd|pwd|secret|api[-_ ]?key|access[-_ ]?key|auth[-_ ]?token|token|credential)s?\b["'`]?\s*[:=]\s*(?:"[^"]+"|'[^']+'|`[^`]+`|(?=\S*\d)[^\s,;)(]{5,})/gi],
  ['email address', /\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g],
];
// Long, and shuffled in a way that words and names are not.
const looksRandom = (word) => /^[0-9a-f]{32,}$/i.test(word) || (word.length >= 24 && /[a-z]/.test(word) && /[A-Z]/.test(word) && /\d/.test(word) && !/^[A-Z]?[a-z]+(?:[A-Z][a-z]+)+\d*$/.test(word));

const EXT = 'mjs|cjs|jsx?|tsx?|py|pyi|rb|php|go|rs|java|kts?|swift|cs|fs|c|cc|cpp|h|hpp|m|scala|clj|exs?|erl|lua|pl|r|dart|vue|svelte|html?|css|scss|less|sql|sqlite3?|db|json|jsonl|ya?ml|toml|ini|cfg|conf|env|lock|md|mdx|txt|csv|tsv|xml|sh|bash|zsh|ps1|bat|gradle|tf|proto|graphql|ipynb|log|pem|key|png|jpe?g|svg|pdf';
const LINE = String.raw`(?::\d+(?:[-:]\d+)?)?`;
const FOLDERS = 'src|lib|libs|app|apps|test|tests|spec|specs|docs?|scripts?|packages?|components?|dist|build|bin|config|public|internal|cmd|pkg|utils?|services?|models?|controllers?|routes|pages|migrations|assets|vendor|node_modules';
const PATHS = [
  new RegExp(String.raw`(?:[A-Za-z]:)?(?:[\w@.~+-]*[\\/])*[\w@~+-][\w@.~+-]*\.(?:${EXT})\b${LINE}`, 'g'),
  // Folders: rooted, ending in a slash, several levels deep, or a usual name.
  new RegExp(String.raw`(?<![\w/:.])(?:~|\.{1,2})?[\\/][\w@.+-]+(?:[\\/][\w@.+-]+)*[\\/]?${LINE}`, 'g'),
  /(?<![\w/:.])[\w@.+-]+(?:\/[\w@.+-]+)+\/(?![\w])/g,
  /(?<![\w/:.])[\w@.+-]+\/(?=[\s.,;:)'"`]|$)/g,
  /(?<![\w/:.])[\w@.+-]+(?:\/[\w@.+-]+){2,}/g,
  new RegExp(String.raw`(?<![\w/:.])(?:${FOLDERS})\/[\w@.+-]+${LINE}`, 'g'),
  /(?<![\w.])\.(?:env|git|npm|docker|eslint|prettier|editor)[\w.-]*/g,
];
// These end like file names but are the names of tools.
const TOOLS = /^(?:node|next|vue|nuxt|express|three|d3|react|discord|socket|chart|moment|ember|backbone|p5|day|alpine|asp|e|i)\.(?:js|io|net|g|e)$/i;

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const ORDINARY = new Set('Will Mark Grace May June Bill Rob Sue Frank Grant Hope Joy Faith Rich Chase Art Max Rose Dawn Claude Jack Pat'.split(' '));
const SHARED_ACCOUNTS = /^(?:root|user|users|admin|ubuntu|runner|home|dev|test|guest|codespace|vscode)$/i;

// Names that belong to whoever ran the race, and to this project's own files.
function knownTo(root, ids) {
  const races = ids.map((id) => loadRace(root, id));
  const setting = (key) => runGit(root, ['config', key]).stdout.trim();
  const fullName = setting('user.name');
  const people = [fullName, setting('user.email'), os.userInfo().username, os.hostname()].filter((n) => n && n.length > 2 && !SHARED_ACCOUNTS.test(n) && !ORDINARY.has(n));
  const parts = fullName.split(/\s+/).filter((n) => n.length > 2 && !ORDINARY.has(n));
  const files = new Set();
  const branches = races.flatMap((race) => race.rivals.map((r) => r.branch));
  for (const ref of new Set([...races.map((race) => race.base), ...branches])) {
    const list = runGit(root, ['ls-tree', '-r', '--name-only', '-z', ref]);
    if (list.ok) for (const file of list.stdout.split('\0').filter(Boolean)) {
      files.add(file);
      const base = path.posix.basename(file);
      // "Makefile" is a name to remove, but a file called "run" is also a word.
      if (/[.A-Z_]/.test(base)) files.add(base);
    }
  }
  return { people, parts, files: [...files].sort((a, b) => b.length - a.length), folders: [root, os.homedir()], ids, branches, folder: path.basename(root) };
}

function cleaner(known, hide) {
  const removed = {};
  const count = (kind) => {
    removed[kind] = (removed[kind] || 0) + 1;
  };
  const fileName = known.files.length ? new RegExp(String.raw`(?<![\w/.-])(?:\.{0,2}\/)?(?:${known.files.map(escape).join('|')})${LINE}(?![\w/-])`, 'g') : null;
  const person = known.people.length ? new RegExp(`(?<![\\w])(?:${known.people.map(escape).join('|')})(?![\\w])`, 'gi') : null;
  const part = known.parts.length ? new RegExp(`(?<![\\w])(?:${known.parts.map(escape).join('|')})(?![\\w])`, 'g') : null;
  const asked = hide.length ? new RegExp(hide.map(escape).sort((a, b) => b.length - a.length).join('|'), 'gi') : null;
  const black = (text, pattern, kind) => text.replace(pattern, () => {
    count(kind);
    return BLACK;
  });
  // "in src/cart.js:16" becomes "in a file", "the existing cart.js" becomes
  // "the existing file", and "next to rooms.py" becomes "next to the code".
  const place = (text, pattern) => text.replace(new RegExp(`(\\b(?:next to|beside|alongside|near)\\s+|\\b(?:the|a|an|this|that|its|their|your|our|my|existing|new|old|same|other|own|separate|single|one|each|every)\\s+)?[\`'"]?(${pattern.source})[\`'"]?`, pattern.flags), (all, article, name) => {
    if (TOOLS.test(name)) return all;
    count('file name');
    if (/^(?:next|beside|alongside|near)/i.test(article || '')) return `${article}the code`;
    return article ? `${article}file` : 'a file';
  });

  const clean = (input) => {
    let text = input;
    for (const [kind, pattern] of SECRETS) text = black(text, pattern, kind);
    text = text.replace(/[A-Za-z0-9+/_=-]{24,}/g, (word) => {
      if (!looksRandom(word)) return word;
      count('token');
      return BLACK;
    });
    for (const folder of known.folders) text = place(text, new RegExp(`${escape(folder)}[\\w@.+/\\\\-]*${LINE}`, 'g'));
    if (person) text = black(text, person, 'personal name');
    if (part) text = black(text, part, 'personal name');
    if (fileName) text = place(text, fileName);
    // Web addresses are for the person to judge. Their paths aren't files.
    text = text.split(/(\bhttps?:\/\/[^\s"'`)<>]+)/).map((piece, i) => (i % 2 ? piece : PATHS.reduce(place, piece))).join('');
    if (asked) text = black(text, asked, 'word you chose');
    return text;
  };
  return { clean, removed, count };
}

// Runs the same search over the finished result, and finds nothing or fails.
export function leftovers(data, known) {
  const texts = [];
  (function walk(value) {
    if (typeof value === 'string') texts.push(value);
    else if (value && typeof value === 'object') Object.values(value).forEach(walk);
  })(data);
  const again = cleaner(known, []);
  for (const text of texts) again.clean(text);
  const found = Object.keys(again.removed);
  const all = texts.join('\n');
  if ([...known.ids, ...known.branches].some((name) => all.includes(name))) found.push('branch name');
  if (/\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(all)) found.push('date and time');
  return found;
}

// The same cleaning for anything else that leaves this computer.
export function cleanedFor(root, ids, make) {
  const known = knownTo(root, ids);
  const data = make(cleaner(known, []).clean);
  const found = leftovers(data, known);
  if (found.length) throw new Error(`The file was not made, because something private was still in it (${found.join(', ')}).`);
  return data;
}

const pick = (from, keys) => Object.fromEntries(keys.filter((k) => from[k] !== undefined && from[k] !== null).map((k) => [k, from[k]]));

export function makeShareable(root, id, { hide = [] } = {}) {
  const view = buildView(root, id);
  if (!view.results) throw new Error('This race has not finished yet.');
  if (!view.map && !view.verdict) throw new Error('This race has no verdict or map yet, so there is nothing to reveal.');
  const known = knownTo(root, [id]);
  const { clean, removed, count } = cleaner(known, hide.map((h) => h.trim()).filter((h) => h.length > 1));
  view.rivals.forEach(() => count('branch name'));

  // Attack names are short codes that nobody sees, so number them.
  const { graft } = view;
  const codes = new Map([...(view.sabotage?.attacks || []).map((a, i) => [a.name, `a${i + 1}`]), ...(graft?.attacks || []).map((a, i) => [a.name, `b${i + 1}`])]);
  const code = (name) => codes.get(name) || 'a0';
  const cite = (text) => {
    if (text === 'tests') return text;
    if (text.startsWith('attack:')) return `attack:${code(text.slice(7))}`;
    count('file name');
    return 'a line of its code';
  };
  const words = (from, keys) => Object.fromEntries(Object.entries(pick(from, keys)).map(([k, v]) => [k, clean(v)]));

  const events = [];
  for (const e of view.events) {
    // Viewers place their own bets, and yours is compared at the end.
    if (['bet', 'choice', 'applied'].includes(e.type)) continue;
    if (e.file) count('file name');
    events.push({
      at: Math.round(e.at / 100) * 100,
      ...pick(e, ['type', 'rival', 'stage', 'who', 'juror', 'id', 'severity', 'part', 'did']),
      // Viewers may know that experience played a part, but not what it was.
      ...(e.memory && { memory: true }),
      ...words(e, ['question', 'choice', 'over', 'why', 'text', 'title', 'expected', 'because', 'how']),
      ...(e.type === 'attack' && { name: code(e.name) }),
    });
  }
  if (view.verdict && !events.some((e) => e.type === 'bets')) {
    const at = events.findIndex((e) => e.type === 'finish');
    events.splice(at + 1, 0, { at: events[at].at, type: 'bets' });
  }

  let data = {
    task: clean(view.task),
    rivals: view.rivals.map((r) => ({ ...pick(r, ['id', 'color', 'sign']), ...words(r, ['name', 'belief']) })),
    reasons: view.reasons,
    events,
    results: Object.fromEntries(Object.entries(view.results).map(([rival, r]) => {
      r.changedTests?.forEach(() => count('file name'));
      return [rival, { ...pick(r, ['outcome', 'added', 'removed', 'files', 'tests', 'originalTests']), changedTests: r.changedTests?.length ? ['tests'] : [] }];
    })),
    sabotage: view.sabotage && {
      ...pick(view.sabotage, ['box', 'skipped', 'letters']),
      attacks: view.sabotage.attacks.map((a) => ({
        name: code(a.name),
        ...pick(a, ['severity', 'old', 'learned']),
        ...words(a, ['title', 'expected', 'because']),
        results: Object.fromEntries(Object.entries(a.results).map(([rival, r]) => [rival, { outcome: r.outcome, saw: clean(r.saw || '') }])),
      })),
    },
    map: view.map?.map((row) => ({
      question: clean(row.question),
      result: row.result,
      cells: Object.fromEntries(Object.entries(row.cells).map(([rival, c]) => [rival, { decision: c.decision, label: clean(c.label), ...(c.brokenBy && { brokenBy: [].concat(c.brokenBy).map(code) }) }])),
    })) ?? null,
    verdict: view.verdict && {
      ...pick(view.verdict, ['recommended', 'split', 'attacked']),
      ruledOut: view.verdict.ruledOut.map((r) => ({ id: r.id, reason: clean(r.reason) })),
      rulings: view.verdict.rulings.map((r) => ({ attack: code(r.attack), ...pick(r, ['rival', 'ruling', 'agreed']), ...words(r, ['title', 'why']) })),
      jurors: view.verdict.jurors.map((j) => ({ ...pick(j, ['seat', 'ranking', 'margin']), why: clean(j.why), points: j.points.map((p) => ({ ...pick(p, ['rival', 'side']), point: clean(p.point), cite: cite(p.cite) })) })),
      points: Object.fromEntries(Object.entries(view.verdict.points).map(([rival, points]) => [rival, points.map((p) => ({ ...pick(p, ['side', 'both']), point: clean(p.point), cite: cite(p.cite) }))])),
    },
    graft: graft && {
      ...pick(graft, ['base', 'quick']),
      parts: graft.parts.map((p) => ({ ...pick(p, ['number', 'kind', 'from']), ...(p.attack && { attack: code(p.attack) }), text: clean(p.text) })),
      result: graft.result && pick(graft.result, ['outcome', 'tests', 'added', 'removed', 'files']),
      old: graft.old.map((a) => ({ name: code(a.name), ...pick(a, ['part', 'before', 'after', 'thrownOut']), ...words(a, ['title', 'expected', 'saw']) })),
      attacks: graft.attacks.map((a) => ({ name: code(a.name), ...pick(a, ['severity']), ...words(a, ['title', 'expected', 'because']), results: Object.fromEntries(Object.entries(a.results).map(([rival, r]) => [rival, { outcome: r.outcome, saw: clean(r.saw || '') }])) })),
      verdict: graft.verdict && {
        ...pick(graft.verdict, ['winner', 'margin']),
        ruledOut: graft.verdict.ruledOut.map((r) => ({ id: r.id, reason: clean(r.reason) })),
        rulings: graft.verdict.rulings.map((r) => ({ attack: code(r.attack), ...pick(r, ['rival', 'ruling']) })),
        jurors: graft.verdict.jurors.map((j) => ({ ...pick(j, ['seat', 'ranking', 'margin']), why: clean(j.why) })),
      },
    },
    maker: { bet: view.bet?.rival ?? null, kept: view.choice?.rival ?? null, chose: Boolean(view.choice) },
  };
  // An attack that was only planned has no result, and so no number.
  data.events = data.events.filter((e) => e.type !== 'attack' || e.name !== 'a0');

  // A rival somebody made up can be named after a customer or a colleague, and
  // its short name is all over the race.
  const added = view.rivals.filter((r) => r.added);
  data = renamed(data, new Map(added.map((r, i) => [r.id, `added-${i + 1}`])));

  const found = leftovers(data, known);
  if (found.length) throw new Error(`The replay was not made, because something private was still in it (${[...new Set(found)].join(', ')}). Black out the words around it and try again.`);
  return { data, removed, check: [...data.rivals.filter((r) => r.id.startsWith('added-')).map((r) => ({ kind: 'rival you added', word: r.name, sentence: r.belief, times: 1 })), ...worthChecking(data, known)], weaknesses: weaknessesOf(view, clean) };
}

function renamed(value, names) {
  if (!names.size) return value;
  const swap = (text) => {
    const [, id, rest] = /^([a-z0-9-]+)(#\d+)?$/.exec(text) || [];
    return names.has(id) ? names.get(id) + (rest || '') : text;
  };
  if (typeof value === 'string') return swap(value);
  if (Array.isArray(value)) return value.map((v) => renamed(v, names));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [swap(k), renamed(v, names)]));
  return value;
}

// What the version you kept is known to be weak against. Sharing the replay
// tells everybody.
function weaknessesOf(view, clean) {
  const { graft } = view;
  const kept = view.choice ? view.choice.rival : view.verdict?.recommended?.id;
  if (!kept || !view.sabotage) return { rival: null, titles: [] };
  const thrown = (verdict, attack) => verdict?.rulings.some((r) => r.attack === attack && r.rival === kept && r.ruling === 'dismissed');
  const hybrid = kept === 'hybrid';
  const first = hybrid ? graft.old.filter((a) => a.after === 'broke' && !a.thrownOut) : view.sabotage.attacks.filter((a) => a.results[kept]?.outcome === 'broke' && !thrown(view.verdict, a.name));
  const later = (graft?.attacks || []).filter((a) => a.results[kept]?.outcome === 'broke' && !thrown(graft.verdict, a.name));
  return { rival: hybrid ? 'The Hybrid' : view.rivals.find((r) => r.id === kept).name, kept: Boolean(view.choice), titles: [...first, ...later].map((a) => clean(a.title)) };
}

const FAMILIAR = new Set('I API APIs JSON HTML CSS HTTP HTTPS SQL SQLite CSV PDF URL URLs ID IDs SKU UUID NaN Map Set Date Object Array Promise TypeError RangeError Error Postgres MySQL Redis Node Python JavaScript TypeScript React Letter English Saboteur Minimalist Paranoid Speedrunner Craftsman Champion User Architect Old-Timer Gambler Monday Tuesday Wednesday Thursday Friday Saturday Sunday January February March April May June July August September October November December'.split(' '));

// Things only you can judge, each with a sentence it appears in.
export function worthChecking(data, known) {
  const found = new Map();
  const add = (kind, word, sentence) => {
    const key = `${kind} ${word}`;
    if (!found.has(key)) found.set(key, { kind, word, sentence, times: 0 });
    found.get(key).times += 1;
  };
  const names = new Set(data.rivals.flatMap((r) => r.name.split(/\s+/)));
  const look = (text) => {
    for (const [url] of text.matchAll(/\bhttps?:\/\/[^\s"'`)<>]+/g)) add('web address', url, text);
    for (const [ip] of text.matchAll(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g)) add('network address', ip, text);
    for (const [number] of text.matchAll(/(?<![\w.])\+?\d[\d -]{6,}\d(?!\w|\.\d)/g)) add('long number', number.trim(), text);
    for (const [name] of text.matchAll(/\b[a-z]+(?:[A-Z][a-z0-9]*)+\b|\b[a-z0-9]+(?:_[a-z0-9]+)+\b|\b[A-Za-z_]\w*(?=\()/g)) add('name from the code', name, text);
    // A capital letter in the middle of a sentence is often somebody's name.
    for (const [, name] of text.matchAll(/(?<=[a-z,;] )([A-Z][a-z]{2,}(?:[ -][A-Z][a-z]+)*)\b/g)) if (!FAMILIAR.has(name) && !names.has(name.split(' ')[0])) add('possible name', name, text);
    if (known.folder.length > 3 && text.toLowerCase().includes(known.folder.toLowerCase())) add('project name', known.folder, text);
  };
  const { rivals, reasons, maker, ...rest } = data;
  (function walk(value, key) {
    if (typeof value === 'string' && !['type', 'rival', 'id', 'name', 'stage', 'who', 'severity', 'outcome', 'tests', 'side', 'cite', 'decision', 'result', 'margin', 'ruling', 'attack'].includes(key)) look(value);
    else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) walk(v, Array.isArray(value) ? key : k);
  })(rest);
  // "Remove" starts a phrase here and "remove" is used there, so it's no name.
  const everything = JSON.stringify(rest);
  for (const [key, { kind, word }] of found) if (kind === 'possible name' && new RegExp(`\\b${escape(word.toLowerCase())}s?\\b`).test(everything)) found.delete(key);
  const order = ['possible name', 'project name', 'web address', 'network address', 'long number', 'name from the code'];
  return [...found.values()].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || b.times - a.times);
}
