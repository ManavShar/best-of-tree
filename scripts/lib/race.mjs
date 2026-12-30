import fs from 'node:fs';
import path from 'node:path';
import { git, runGit, RACE_IDENTITY } from './git.mjs';
import { HOME, projectRoot, uncommitted, fingerprint, detectTestCommand, runTests, isTestFile } from './project.mjs';
import { loadRivals, pickRivals } from './rivals.mjs';
import { writeBrief } from './brief.mjs';
import { wasGuarded } from './guard.mjs';

export const RACE_ID = /^\d{8}-\d{6}-[a-z0-9-]+$/;
const TYPES = new Set(['stage', 'decision', 'say']);
export const STAGES = ['planning', 'building', 'testing', 'done', 'stuck'];
// Left behind by running things, not written by a rival.
const LITTER = ['node_modules', '__pycache__', '.pytest_cache'].map((dir) => `:(exclude,glob)**/${dir}/**`);
const LIMITS = { question: 140, choice: 200, over: 200, why: 400, file: 200, text: 240 };

const writeJson = (file, data) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
};
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

export function raceFolder(root, id) {
  if (!RACE_ID.test(id || '')) throw new Error(`"${id}" is not a race id.`);
  const folder = path.join(root, HOME, 'races', id);
  if (!fs.existsSync(path.join(folder, 'race.json'))) throw new Error(`There is no race called ${id}.`);
  return folder;
}
export const loadRace = (root, id) => ({ folder: raceFolder(root, id), ...readJson(path.join(raceFolder(root, id), 'race.json')) });

export function listRaces(root) {
  const folder = path.join(root, HOME, 'races');
  if (!fs.existsSync(folder)) return [];
  return fs.readdirSync(folder).filter((id) => RACE_ID.test(id) && fs.existsSync(path.join(folder, id, 'race.json'))).sort();
}

export function appendEvent(folder, event) {
  fs.appendFileSync(path.join(folder, 'events.jsonl'), `${JSON.stringify({ at: new Date().toISOString(), ...event })}\n`);
}
export function readEvents(folder) {
  const file = path.join(folder, 'events.jsonl');
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
}

export function readUsage(folder, rivalId) {
  const dir = path.join(folder, 'usage');
  if (!fs.existsSync(dir)) return null;
  const parts = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => readJson(path.join(dir, f))).filter((u) => u.rival === rivalId);
  if (!parts.length) return null;
  const sum = (key) => parts.reduce((total, part) => total + (part[key] || 0), 0);
  return { newTokens: sum('newTokens'), cachedTokens: sum('cachedTokens') };
}

export const readResults = (folder) => (fs.existsSync(path.join(folder, 'results.json')) ? readJson(path.join(folder, 'results.json')) : null);
export const readMap = (folder) => (fs.existsSync(path.join(folder, 'map.json')) ? readJson(path.join(folder, 'map.json')) : null);

// What one rival has cost in this project so far. Null until a race finishes:
// we would rather say "unknown" than guess.
export function measuredCost(root) {
  const seen = listRaces(root)
    .map((id) => readResults(path.join(root, HOME, 'races', id)))
    .flatMap((results) => results?.rivals || [])
    .filter((r) => r.usage);
  if (!seen.length) return null;
  const mean = (pick) => Math.round(seen.reduce((total, r) => total + pick(r), 0) / seen.length);
  return { runs: seen.length, newTokens: mean((r) => r.usage.newTokens), cachedTokens: mean((r) => r.usage.cachedTokens), minutes: Math.round(mean((r) => (r.minutes || 0) * 10)) / 10 };
}

// Git's own private ignore list, so the user's .gitignore stays untouched.
function hideHome(root) {
  const raw = git(root, ['rev-parse', '--git-path', 'info/exclude']).trim();
  const file = path.resolve(root, raw);
  const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  if (current.split(/\r?\n/).includes(`/${HOME}/`)) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${current}${current && !current.endsWith('\n') ? '\n' : ''}/${HOME}/\n`);
}

function newId(task, now) {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  const words = task.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32).replace(/-$/, '');
  return `${stamp}-${words || 'race'}`;
}

export async function startRace({ cwd, task, rivals, test, ignoreUncommitted = false, timeoutMs, now = new Date() }) {
  const root = projectRoot(cwd);
  task = (task || '').trim();
  if (!task) throw new Error('A race needs a task.');
  const cast = pickRivals(loadRivals(), rivals);
  if (!runGit(root, ['rev-parse', '--verify', 'HEAD']).ok) throw new Error('This project has no commits yet. Make one first, so every rival starts from the same point.');
  hideHome(root);
  const pending = uncommitted(root);
  if (pending && !ignoreUncommitted) {
    throw Object.assign(new Error(`You have ${pending} uncommitted change(s). Rivals start from your last commit, so they would not see them. Commit first, or start again with --ignore-uncommitted.`), { code: 'UNCOMMITTED' });
  }

  const id = newId(task, now);
  const folder = path.join(root, HOME, 'races', id);
  if (fs.existsSync(folder)) throw new Error(`Race ${id} already exists. Try again in a second.`);
  const base = git(root, ['rev-parse', 'HEAD']).trim();
  const testCommand = test === undefined ? detectTestCommand(root) : test || null;
  const entries = cast.map((rival) => ({
    id: rival.id,
    name: rival.name,
    belief: rival.belief,
    color: rival.color,
    branch: `bestoftree/${id}/${rival.id}`,
    tree: path.join(folder, 'trees', rival.id),
    brief: path.join(folder, 'briefs', `${rival.id}.md`),
  }));

  fs.mkdirSync(folder, { recursive: true });
  const made = [];
  try {
    // Run the tests before anyone starts. Otherwise a rival could be blamed
    // for something that was already broken.
    const baselineTree = path.join(folder, 'trees', '_baseline');
    let baseline = { status: 'none' };
    if (testCommand) {
      git(root, ['worktree', 'add', '--detach', baselineTree, base]);
      made.push({ tree: baselineTree });
      baseline = await runTests(baselineTree, testCommand, { timeoutMs });
      git(root, ['worktree', 'remove', '--force', baselineTree]);
      made.pop();
    }
    for (const entry of entries) {
      git(root, ['worktree', 'add', '-b', entry.branch, entry.tree, base]);
      made.push(entry);
    }
    const race = { id, task, base, testCommand, baseline, root, project: fingerprint(root), startedAt: now.toISOString(), rivals: entries };
    writeJson(path.join(folder, 'race.json'), race);
    const files = git(root, ['ls-tree', '-r', '--name-only', '-z', base]).split('\0').filter(Boolean);
    for (const entry of entries) writeBrief(race, entry, cast.find((r) => r.id === entry.id), files);
    appendEvent(folder, { type: 'start', task, rivals: entries.map((e) => e.id) });
    return { folder, ...race };
  } catch (error) {
    for (const entry of made) {
      runGit(root, ['worktree', 'remove', '--force', entry.tree]);
      if (entry.branch) runGit(root, ['branch', '-D', entry.branch]);
    }
    fs.rmSync(folder, { recursive: true, force: true });
    throw error;
  }
}

// Notes end up in terminals and web pages, so control characters are removed.
const clean = (value, limit) =>
  String(value ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]+/g, ' ').trim().slice(0, limit);

export function parseNotes(text) {
  const trimmed = text.trim();
  if (!trimmed) throw new Error('There were no notes to log.');
  if (trimmed.startsWith('[')) return JSON.parse(trimmed);
  return trimmed.split('\n').filter((line) => line.trim()).map((line) => JSON.parse(line));
}

export function logNotes(root, id, rivalId, notes) {
  const race = loadRace(root, id);
  if (!race.rivals.some((r) => r.id === rivalId)) throw new Error(`${rivalId} is not in this race.`);
  if (readResults(race.folder)) throw new Error('This race is already finished.');
  const events = notes.map((note, index) => {
    const where = `Note ${index + 1}`;
    if (!TYPES.has(note?.type)) throw new Error(`${where}: "type" must be stage, decision or say.`);
    const event = { type: note.type, rival: rivalId };
    if (note.type === 'stage') {
      if (!STAGES.includes(note.stage)) throw new Error(`${where}: "stage" must be one of ${STAGES.join(', ')}.`);
      event.stage = note.stage;
    } else if (note.type === 'say') {
      event.text = clean(note.text, LIMITS.text);
      if (!event.text) throw new Error(`${where}: "text" is empty.`);
    } else {
      for (const key of ['question', 'choice', 'over', 'why', 'file']) event[key] = clean(note[key], LIMITS[key]);
      for (const key of ['question', 'choice', 'why']) if (!event[key]) throw new Error(`${where}: a decision needs "${key}".`);
    }
    return event;
  });
  for (const event of events) appendEvent(race.folder, event);
  return raceNews(race, rivalId);
}

// Only stages are shared between rivals. Sharing decisions would make them copy
// or avoid each other, and the comparison would mean nothing.
export function raceNews(race, exceptId) {
  const latest = {};
  for (const event of readEvents(race.folder)) if (event.type === 'stage') latest[event.rival] = event.stage;
  return race.rivals
    .filter((r) => r.id !== exceptId)
    .map((r) => {
      const stage = latest[r.id];
      if (!stage) return `${r.name} hasn't started.`;
      return stage === 'done' ? `${r.name} is done.` : `${r.name} is ${stage}.`;
    });
}

export function decisionsOf(folder) {
  const counts = {};
  return readEvents(folder)
    .filter((event) => event.type === 'decision')
    .map(({ type, at, ...decision }) => {
      counts[decision.rival] = (counts[decision.rival] || 0) + 1;
      return { id: `${decision.rival}#${counts[decision.rival]}`, ...decision };
    });
}

function changesOf(root, entry, base) {
  const files = [];
  const parts = git(root, ['diff', '--numstat', '--no-renames', '-z', base, entry.branch]).split('\0').filter(Boolean);
  for (const part of parts) {
    const [added, removed, ...name] = part.split('\t');
    files.push({ file: name.join('\t'), added: Number(added) || 0, removed: Number(removed) || 0 });
  }
  return files;
}

// Puts the old versions of edited tests back for one run, so we can say whether
// the new code still satisfies them.
async function runOriginalTests(entry, race, files, timeoutMs) {
  if (!race.testCommand) return 'none';
  git(entry.tree, ['checkout', race.base, '--', ...files]);
  const run = await runTests(entry.tree, race.testCommand, { timeoutMs });
  git(entry.tree, ['reset', '-q', '--hard', 'HEAD']);
  return run.status;
}

export async function finishRace(root, id, { timeoutMs } = {}) {
  const race = loadRace(root, id);
  if (readResults(race.folder)) return readResults(race.folder);
  const events = readEvents(race.folder);
  const rivals = [];
  for (const entry of race.rivals) {
    const mine = events.filter((e) => e.rival === entry.id);
    const result = { id: entry.id, name: entry.name, branch: entry.branch, usage: readUsage(race.folder, entry.id) };
    result.stage = mine.filter((e) => e.type === 'stage').at(-1)?.stage || 'not started';
    result.guarded = wasGuarded(root, id, entry.id);
    result.blockedCalls = mine.filter((e) => e.type === 'blocked').length;
    const last = mine.filter((e) => e.type !== 'blocked').at(-1);
    result.minutes = last ? Math.round((Date.parse(last.at) - Date.parse(race.startedAt)) / 6000) / 10 : null;
    if (!fs.existsSync(entry.tree)) {
      rivals.push({ ...result, outcome: 'missing', files: [], added: 0, removed: 0, changedTests: [], tests: { status: 'none' } });
      continue;
    }
    git(entry.tree, ['add', '-A', '--', '.', ...LITTER]);
    if (!runGit(entry.tree, ['diff', '--cached', '--quiet']).ok) {
      git(entry.tree, [...RACE_IDENTITY, 'commit', '--no-verify', '-q', '-m', `${entry.name}: ${race.task}`.slice(0, 200)]);
    }
    const files = changesOf(root, entry, race.base);
    result.files = files.map((f) => f.file);
    result.added = files.reduce((n, f) => n + f.added, 0);
    result.removed = files.reduce((n, f) => n + f.removed, 0);
    // Editing a test that already existed is sometimes right and sometimes how
    // a failure gets hidden. Either way the user should know.
    result.changedTests = files.filter((f) => isTestFile(f.file) && runGit(root, ['cat-file', '-e', `${race.base}:${f.file}`]).ok).map((f) => f.file);
    result.outcome = files.length ? 'built' : 'no changes';
    // Run the tests ourselves. A rival saying "they pass" isn't evidence.
    result.tests = files.length ? await runTests(entry.tree, race.testCommand, { timeoutMs }) : { status: 'none' };
    result.originalTests = result.changedTests.length ? await runOriginalTests(entry, race, result.changedTests, timeoutMs) : null;
    rivals.push(result);
  }
  const results = { id, finishedAt: new Date().toISOString(), projectUntouched: fingerprint(root) === race.project, rivals };
  writeJson(path.join(race.folder, 'results.json'), results);
  appendEvent(race.folder, { type: 'finish' });
  return results;
}

// One row per line, because Claude Code won't pre-approve a command that holds
// JSON: split | Where is it stored? | minimalist#1 a cookie | paranoid#2 a database
export function parseMap(text) {
  return text.split('\n').filter((line) => line.trim()).map((line) => {
    const [result, question, ...parts] = line.split('|').map((part) => part.trim());
    const cells = {};
    for (const part of parts.filter(Boolean)) {
      const cell = /^([a-z][a-z0-9-]*)(#\d+)\s*(.*)$/.exec(part);
      if (!cell) throw new Error(`"${part}" should look like: paranoid#2 a database`);
      if (cells[cell[1]]) throw new Error(`${cell[1]} appears twice in "${question}".`);
      cells[cell[1]] = { decision: cell[1] + cell[2], label: cell[3] };
    }
    return { result, question, cells };
  });
}

// The map is written by the coordinating Claude, which can misread things. So
// each cell has to point at a decision that rival really logged.
export function saveMap(root, id, rows) {
  const race = loadRace(root, id);
  const known = new Map(decisionsOf(race.folder).map((d) => [d.id, d]));
  if (!Array.isArray(rows) || !rows.length) throw new Error('The map needs at least one row.');
  const saved = rows.map((row, index) => {
    const where = `Row ${index + 1}`;
    const question = clean(row.question, LIMITS.question);
    if (!question) throw new Error(`${where}: missing "question".`);
    if (!['split', 'agree'].includes(row.result)) throw new Error(`${where}: "result" must be split or agree.`);
    const cells = {};
    for (const [rivalId, cell] of Object.entries(row.cells || {})) {
      if (!race.rivals.some((r) => r.id === rivalId)) throw new Error(`${where}: ${rivalId} is not in this race.`);
      const decision = known.get(cell?.decision);
      if (!decision) throw new Error(`${where}: "${cell?.decision}" is not a logged decision.`);
      if (decision.rival !== rivalId) throw new Error(`${where}: ${cell.decision} doesn't belong to ${rivalId}.`);
      cells[rivalId] = { decision: cell.decision, label: clean(cell.label, 40) || clean(decision.choice, 40) };
    }
    if (Object.keys(cells).length < 2) throw new Error(`${where}: compare at least two rivals.`);
    return { question, result: row.result, cells };
  });
  writeJson(path.join(race.folder, 'map.json'), saved);
  return saved;
}

export function cleanRace(root, id, { deleteBranches = false } = {}) {
  const race = loadRace(root, id);
  for (const entry of race.rivals) {
    if (fs.existsSync(entry.tree)) git(root, ['worktree', 'remove', '--force', entry.tree]);
    if (deleteBranches && runGit(root, ['show-ref', '--verify', '--quiet', `refs/heads/${entry.branch}`]).ok) git(root, ['branch', '-D', entry.branch]);
  }
  runGit(root, ['worktree', 'prune']);
  return { id, branchesDeleted: deleteBranches };
}
