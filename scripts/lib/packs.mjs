// Rivals that didn't come with the plugin: your own, a project's, and packs from
// a file or GitHub. Everything is shown before it counts, and what was approved
// is remembered outside the project, so a project can't approve itself.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { runGit } from './git.mjs';
import { clean } from './notes.mjs';
import { freeColor } from './colors.mjs';
import { loadRivals, checkRival, slugOf, SPECIALISTS } from './rivals.mjs';
import { DRAWINGS } from '../../ui/symbols.js';

const BIGGEST = 8000;
const MOST = 12;
const home = () => path.join(process.env.BEST_OF_TREE_HOME || os.homedir(), '.best-of-tree');
const mineDir = () => path.join(home(), 'rivals');
const projectDir = (root) => path.join(root, '.claude', 'rivals');
const stateFile = () => path.join(home(), 'rivals.json');
const readState = () => ({ approved: {}, added: {}, ...(fs.existsSync(stateFile()) ? JSON.parse(fs.readFileSync(stateFile(), 'utf8')) : {}) });
function saveState(state) {
  fs.mkdirSync(home(), { recursive: true });
  fs.writeFileSync(stateFile(), `${JSON.stringify(state, null, 2)}\n`);
}
const printOf = (...texts) => crypto.createHash('sha256').update(JSON.stringify(texts)).digest('hex').slice(0, 12);

// Only ordinary files of a sensible size. Links could point anywhere.
function filesIn(dir) {
  if (!fs.existsSync(dir) || !fs.lstatSync(dir).isDirectory()) return [];
  return fs.readdirSync(dir).filter((f) => /\.md$/i.test(f) && !/^readme\.md$/i.test(f)).sort().map((f) => path.join(dir, f))
    .filter((file) => fs.lstatSync(file).isFile() && fs.lstatSync(file).size <= BIGGEST).map((file) => ({ file, text: fs.readFileSync(file, 'utf8') }));
}

// A README or a list of agents isn't a pack, so files are judged by content.
const looksRight = ({ text }) => /^\ufeff?---\r?\n(?:.*\r?\n)*?belief:/.test(text);
const firstPack = (folders, read) => {
  for (const folder of folders) {
    const found = read(folder).filter(looksRight);
    if (found.length) return found;
  }
  return [];
};

// "The User's Champion" is called champion for short, so both names are taken.
const named = (list, id) => list.find((r) => r.id === id || slugOf(r.name) === id);

// Everybody who can race here, everybody who still needs a look, and files that
// can't be used, with the reason.
export function everyone(root) {
  const ready = [...loadRivals().map((r) => ({ ...r, from: 'built in' })), ...loadRivals(SPECIALISTS).map((r) => ({ ...r, from: 'specialists' }))];
  const [waiting, broken] = [[], []];
  const { approved } = readState();
  const load = (files, from) => {
    for (const { file, text } of files) {
      const { rival, problems } = checkRival(text);
      if (problems.length) broken.push({ file, why: problems.join('; ') });
      else if (named([...ready, ...waiting], rival.id)) broken.push({ file, why: `there is already a rival called ${rival.name}` });
      else if (from === 'project' && !approved[printOf(text)]) waiting.push({ id: rival.id, name: rival.name, changed: Object.values(approved).some((a) => a.id === rival.id && a.root === root) });
      else ready.push({ ...rival, from });
    }
  };
  load(filesIn(mineDir()), 'you');
  if (root) load(filesIn(projectDir(root)), 'project');
  return { ready, waiting, broken };
}

// Two rivals in one race never share a colour or a drawing. The ones that came
// with the plugin keep theirs, and added ones make room.
export function dressed(cast) {
  const own = (r) => r.from === 'built in';
  const [colors, signs] = [cast.filter(own).map((r) => r.color), []];
  const free = cast.filter((r) => !own(r)).sort((a, b) => (a.from === 'specialists' ? 0 : 1) - (b.from === 'specialists' ? 0 : 1));
  const looks = new Map();
  for (const rival of free) {
    const color = freeColor(rival.color, colors);
    const sign = rival.sign && !signs.includes(rival.sign) ? rival.sign : DRAWINGS.find((d) => !signs.includes(d) && !free.some((r) => r.sign === d)) || DRAWINGS.find((d) => !signs.includes(d));
    colors.push(color);
    signs.push(sign);
    looks.set(rival.id, { color, sign });
  }
  return cast.map((r) => ({ ...r, ...looks.get(r.id) }));
}

const LINK = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:\/(?:tree|blob)\/(?!-)([\w.-]+)(?:\/([\w./ -]*))?)?\/?$/;

// Reads a public repository without ever unpacking it: no checkout, no hooks,
// no submodules, no saved logins. Only small rival files are fetched.
function fromGitHub(link) {
  const [, owner, repo, ref, place = ''] = LINK.exec(link) || [];
  if (!owner || /(?:^|\/)\.\.(?:\/|$)/.test(place)) throw new Error('That link has to look like https://github.com/somebody/their-rivals, or point to a folder or file in it.');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'bestoftree-pack-'));
  try {
    const cloned = runGit(temp, ['-c', 'credential.helper=', '-c', 'protocol.allow=never', '-c', 'protocol.https.allow=always', 'clone', '--quiet', '--bare', '--depth', '1', '--no-tags', '--single-branch', '--filter=blob:none', ...(ref ? ['--branch', ref] : []), `https://github.com/${owner}/${repo}.git`, 'pack'], { timeoutMs: 60_000 });
    if (!cloned.ok) throw new Error(`GitHub didn't hand over ${owner}/${repo}${ref ? ` (${ref})` : ''}. Is it public, and is the link right?`);
    const dir = path.join(temp, 'pack');
    const list = runGit(dir, ['ls-tree', '-r', '-z', 'HEAD']).stdout.split('\0').filter(Boolean).map((line) => /^(\d+) blob (\w+)\t(.*)$/s.exec(line)).filter((m) => m && m[1].startsWith('100')).map(([, , id, file]) => ({ id, file }));
    const wanted = place.replace(/\/+$/, '');
    const inside = (folder) => list.filter(({ file }) => path.posix.dirname(file) === folder && /\.md$/i.test(file) && !/(?:^|\/)readme\.md$/i.test(file));
    const read = (found) => found.map(({ id, file }) => ({ file, text: runGit(dir, ['-c', 'credential.helper=', 'cat-file', 'blob', id], { timeoutMs: 20_000 }).stdout })).filter((f) => f.text.length <= BIGGEST);
    const single = list.filter(({ file }) => file === wanted && /\.md$/i.test(file));
    // A folder with this many texts is documentation, and each one is a download.
    const files = single.length ? read(single) : firstPack(['', 'rivals', '.claude/rivals'].map((f) => path.posix.join(wanted, f)), (folder) => (inside(folder).length > 40 ? [] : read(inside(folder))));
    return { label: `github.com/${owner}/${repo}`, commit: runGit(dir, ['rev-parse', 'HEAD']).stdout.trim().slice(0, 10), files };
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

function gather(root, source, stdin) {
  if (source === '-') return { label: 'made here', files: [{ file: 'new rival', text: stdin() }] };
  if (/^[a-z]+:\/\//i.test(source)) return fromGitHub(source);
  const waiting = /^[a-z][a-z0-9-]*$/.test(source) && filesIn(projectDir(root)).find(({ text }) => checkRival(text).rival?.id === source);
  if (waiting) return { label: 'this project', approve: true, files: [waiting] };
  const full = path.resolve(source.replace(/^~(?=\/|$)/, os.homedir()));
  if (!fs.existsSync(full)) throw new Error(`There is nothing at ${full}.`);
  if (fs.statSync(full).isDirectory()) return { label: path.basename(full), files: firstPack(['', 'rivals', '.claude/rivals'].map((f) => path.join(full, f)), filesIn) };
  if (fs.statSync(full).size > BIGGEST) throw new Error('That file is too long to be a rival.');
  return { label: path.basename(full), files: [{ file: full, text: fs.readFileSync(full, 'utf8') }] };
}

// Shows what would be added, and changes nothing.
export function look(root, source, { stdin, as } = {}) {
  const { files: likely, ...rest } = gather(root, source, stdin);
  if (!likely.length) throw new Error('There are no rivals there. A rival is a short .md file with a name and a belief at the top. If they are in a folder of their own, link to that.');
  if (likely.length > MOST) throw new Error(`A pack can have ${MOST} rivals at most, and this one has ${likely.length}.`);
  if (as && likely.length > 1) throw new Error('Only a single rival can be given another name.');
  const { ready } = everyone(root);
  const seen = new Set();
  const rivals = likely.map(({ file, text: raw }, i) => {
    const renamed = as ? raw.replace(/^name:.*$/m, () => `name: ${as}`) : raw;
    const { rival, problems, odd, text } = checkRival(renamed);
    const known = rival && named(ready, rival.id);
    const problem = [...problems];
    if (known && ['built in', 'specialists'].includes(known.from)) problem.push(`${known.name} already exists. It needs another name`);
    if (rival && seen.has(rival.id)) problem.push('two rivals here have the same name');
    seen.add(rival?.id);
    // A text that isn't accepted isn't passed on either.
    if (problem.length) return { number: i + 1, file: clean(path.basename(file), 60), name: clean(rival?.name, 24), problems: problem };
    return { number: i + 1, id: rival.id, name: rival.name, status: !known || rest.approve ? 'new' : known.character === rival.character && known.belief === rival.belief ? 'you already have it' : `changes the ${known.name.replace(/^The /, '')} you have`, readTwice: odd, text };
  });
  return { ...rest, print: printOf(...likely.map((f) => f.text), as || ''), rivals };
}

export function add(root, source, { stdin, as, print, only, project }) {
  const seen = look(root, source, { stdin, as });
  if (seen.approve) throw new Error('This one is in the project already. Approve it instead.');
  if (!print) throw new Error('Look at it first, and pass on the "print" from there.');
  if (seen.print !== print) throw new Error('This is not what you looked at. The text has changed since, so look again.');
  const numbers = only ? only.split(',').map(Number) : seen.rivals.map((r) => r.number);
  const chosen = seen.rivals.filter((r) => numbers.includes(r.number));
  if (!chosen.length || chosen.length !== new Set(numbers).size) throw new Error(`"--only" takes numbers from 1 to ${seen.rivals.length}, such as 1,3.`);
  const bad = chosen.filter((r) => r.problems);
  if (bad.length) throw new Error(`Nothing was added. ${bad.map((r) => `${r.name || r.file}: ${r.problems.join('; ')}`).join('. ')}.`);
  const dir = project ? projectDir(root) : mineDir();
  const state = readState();
  const { ready } = everyone(root);
  for (const r of chosen) {
    const known = named(ready, r.id);
    if (known && known.from !== (project ? 'project' : 'you')) throw new Error(`You already have ${known.name} ${known.from === 'you' ? 'for all your projects' : 'in this project'}. Remove it there first, or add this one under another name.`);
  }
  fs.mkdirSync(dir, { recursive: true });
  const added = chosen.map((r) => {
    const file = path.join(dir, `${r.id}.md`);
    if (fs.existsSync(file) && fs.lstatSync(file).isSymbolicLink()) throw new Error(`${file} is a link to somewhere else, so it was left alone.`);
    fs.writeFileSync(file, r.text);
    if (project) state.approved[printOf(r.text)] = { id: r.id, root };
    state.added[project ? `${root}#${r.id}` : r.id] = { from: seen.label, ...(seen.commit && { commit: seen.commit }) };
    return { id: r.id, name: r.name, file };
  });
  saveState(state);
  return { added, for: project ? 'this project' : 'all your projects' };
}

// For rivals that came with a project.
export function approve(root, id, print) {
  const seen = look(root, id);
  if (!seen.approve) throw new Error('Only rivals that came with this project need approval.');
  if (seen.print !== print) throw new Error('This is not what you looked at. The text has changed since, so look again.');
  const [rival] = seen.rivals;
  if (rival.problems) throw new Error(`${rival.name || id} can't race: ${rival.problems.join('; ')}.`);
  const state = readState();
  const { text } = filesIn(projectDir(root)).find((f) => checkRival(f.text).rival?.id === id);
  state.approved[printOf(text)] = { id, root };
  saveState(state);
  return { approved: rival.name };
}

export function remove(root, name) {
  const id = slugOf(name);
  for (const [dir, where, key] of [[projectDir(root), 'this project', `${root}#${id}`], [mineDir(), 'all your projects', id]]) {
    const hit = filesIn(dir).find(({ text }) => checkRival(text).rival?.id === id);
    if (!hit) continue;
    fs.rmSync(hit.file);
    const state = readState();
    delete state.added[key];
    saveState(state);
    return { removed: id, from: where, file: hit.file };
  }
  if (everyone(root).ready.some((r) => r.id === id)) throw new Error('That rival came with Best of Tree and can’t be removed. Just don’t pick it.');
  throw new Error(`You have no rival called "${name}".`);
}

export function listEveryone(root) {
  const { ready, waiting, broken } = everyone(root);
  const { added } = readState();
  const about = (r) => added[r.from === 'project' ? `${root}#${r.id}` : r.id]?.from;
  return {
    rivals: ready.map(({ id, name, belief, shines, clashes, from }) => ({ id, name, belief, shines, clashes, from, ...(['you', 'project'].includes(from) && about({ id, from }) && { addedFrom: about({ id, from }) }) })),
    ...(waiting.length && { waiting }),
    ...(broken.length && { broken: broken.map((b) => ({ file: b.file, why: clean(b.why, 300) })) }),
  };
}
