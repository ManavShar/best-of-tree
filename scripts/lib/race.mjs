import fs from 'node:fs';
import path from 'node:path';
import { git, runGit, RACE_IDENTITY } from './git.mjs';
import { HOME, projectRoot, uncommitted, fingerprint, detectTestCommand, runTests, isTestFile } from './project.mjs';
import { pickRivals } from './rivals.mjs';
import { linkPackages, testsNoticeChanges } from './copies.mjs';
import { everyone, dressed } from './packs.mjs';
import { HYBRID, loadDuel } from './hybrid.mjs';
import { writeBrief } from './brief.mjs';
import { wasGuarded } from './guard.mjs';
import { clean, LIMITS } from './notes.mjs';
import { readSabotage, removeArena } from './sabotage.mjs';
import { removeBench } from './jury.mjs';
import { remindersFor, historyFor } from './memory.mjs';

export const RACE_ID = /^\d{8}-\d{6}-[a-z0-9-]+$/;
// Left behind by running things, not written by a rival.
// The second form is for a folder that is only a link to one.
const LITTER = ['node_modules', '__pycache__', '.pytest_cache'].flatMap((dir) => [`:(exclude,glob)**/${dir}/**`, `:(exclude,glob)**/${dir}`]);
export const SABOTEUR = 'saboteur';
export const JURORS = ['juror-1', 'juror-2'];

export const writeJson = (file, data) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
};
export const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

export function raceFolder(root, id) {
  if (!RACE_ID.test(id || '')) throw new Error(`"${id}" is not a race id.`);
  const folder = path.join(root, HOME, 'races', id);
  if (!fs.existsSync(path.join(folder, 'race.json'))) throw new Error(`There is no race called ${id}.`);
  return folder;
}
export const loadRace = (root, id) => ({ folder: raceFolder(root, id), ...readJson(path.join(raceFolder(root, id), 'race.json')) });

// The duel of a hybrid is stored like a race, but it belongs to another one.
export function listRaces(root, { duels = false } = {}) {
  const folder = path.join(root, HOME, 'races');
  if (!fs.existsSync(folder)) return [];
  return fs.readdirSync(folder).filter((id) => RACE_ID.test(id) && fs.existsSync(path.join(folder, id, 'race.json')) && (duels || !readJson(path.join(folder, id, 'race.json')).parent)).sort();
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
  const folders = listRaces(root).map((id) => path.join(root, HOME, 'races', id));
  const seen = folders.flatMap((folder) => readResults(folder)?.rivals || []).filter((r) => r.usage);
  const average = (list) => (list.length ? Math.round(list.reduce((a, b) => a + b, 0) / list.length) : null);
  const sabotage = folders.map((folder) => readUsage(folder, SABOTEUR)?.newTokens).filter(Boolean);
  const jury = folders.map((folder) => JURORS.reduce((sum, id) => sum + (readUsage(folder, id)?.newTokens || 0), 0)).filter(Boolean);
  if (!seen.length) return null;
  const mean = (pick) => Math.round(seen.reduce((total, r) => total + pick(r), 0) / seen.length);
  return { runs: seen.length, newTokens: mean((r) => r.usage.newTokens), cachedTokens: mean((r) => r.usage.cachedTokens), minutes: Math.round(mean((r) => (r.minutes || 0) * 10)) / 10, saboteurNewTokens: average(sabotage), juryNewTokens: average(jury) };
}

// Git's own private ignore list, so the user's .gitignore stays untouched.
export function hideHome(root) {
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

export async function startRace({ cwd, task, rivals, test, ignoreUncommitted = false, memory = true, failingTests = true, timeoutMs, now = new Date() }) {
  if (process.platform === 'win32' && !process.env.BEST_OF_TREE_ON_WINDOWS) throw new Error('Best of Tree doesn\'t work on Windows yet. It needs Linux or macOS. Inside WSL, which is a Linux, it should work, but nobody has tested that.');
  const root = projectRoot(cwd);
  task = (task || '').trim();
  if (!task) throw new Error('A race needs a task.');
  const { ready, waiting } = everyone(root);
  const cast = dressed(pickRivals(ready, rivals, waiting));
  if (!runGit(root, ['rev-parse', '--verify', 'HEAD']).ok) throw new Error('This project has no commits yet. Make one first, so every rival starts from the same point.');
  hideHome(root);
  const pending = uncommitted(root);
  if (pending && !ignoreUncommitted) {
    throw Object.assign(new Error(`You have ${pending} uncommitted change(s). Rivals start from your last commit, so they would not see them. Commit first, or start again with --ignore-uncommitted.`), { code: 'UNCOMMITTED' });
  }

  // Two races with the same task can start in the same second.
  const first = newId(task, now);
  let id = first;
  for (let n = 2; fs.existsSync(path.join(root, HOME, 'races', id)); n += 1) id = `${first}-${n}`;
  const folder = path.join(root, HOME, 'races', id);
  const base = git(root, ['rev-parse', 'HEAD']).trim();
  const testCommand = test === undefined ? detectTestCommand(root) : test || null;
  const entries = cast.map((rival) => ({
    id: rival.id,
    name: rival.name,
    belief: rival.belief,
    color: rival.color,
    ...(rival.sign && { sign: rival.sign }),
    from: rival.from,
    branch: `bestoftree/${id}/${rival.id}`,
    tree: path.join(folder, 'trees', rival.id),
    brief: path.join(folder, 'briefs', `${rival.id}.md`),
    memories: memory ? remindersFor(root, rival.id) : [],
    history: memory ? historyFor(root, rival.id, cast.filter((r) => r.id !== rival.id).map((r) => r.id)) : [],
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
      linkPackages(root, baselineTree);
      baseline = await runTests(baselineTree, testCommand, { timeoutMs });
      if (!failingTests && baseline.status !== 'passed') {
        const why = baseline.status === 'timeout' ? 'did not finish in time' : 'fail';
        throw Object.assign(new Error(`The tests ${why} in a fresh copy of your last commit, before anyone has changed anything. Every version would fail too, so they couldn't tell the versions apart.

A copy only has what git tracks. If the tests pass in your own folder, something they need isn't in git, most often built files or a settings file. Then a command that builds first helps, such as --test "npm run build && npm test". If only a few tests fail, one that leaves those out helps too. Otherwise add --no-tests, or --despite-failing-tests to race with them as they are.

The end of what "${testCommand}" said:
${baseline.tail.trim().slice(-2500)}`), { code: 'TESTS_FAIL' });
      }
      // They pass, but do they look at the copy at all?
      if (baseline.status === 'passed' && (await testsNoticeChanges(baselineTree, testCommand, baseline.seconds)) === false) {
        throw Object.assign(new Error(`The tests still pass when all code in a copy is broken. So "${testCommand}" checks your original project and not what a rival writes, and "tests pass" would mean nothing. This happens when the project is installed as a link to itself. Pass on a command that tests the folder it runs in with --test "<command>", or race without tests with --no-tests.`), { code: 'TESTS_ELSEWHERE' });
      }
      git(root, ['worktree', 'remove', '--force', baselineTree]);
      made.pop();
    }
    for (const entry of entries) {
      git(root, ['worktree', 'add', '-b', entry.branch, entry.tree, base]);
      made.push(entry);
      linkPackages(root, entry.tree);
    }
    const race = { id, task, base, memory, testCommand, baseline, root, project: fingerprint(root), startedAt: now.toISOString(), rivals: entries };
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

// A copy points back at its project through a small .git file. If something
// changed it, git commands meant for the copy would act on another repository.
export function checkLink(root, tree) {
  const common = fs.realpathSync(path.resolve(root, git(root, ['rev-parse', '--git-common-dir']).trim()));
  const link = path.join(tree, '.git');
  const target = fs.lstatSync(link).isFile() && /^gitdir: (.+)$/m.exec(fs.readFileSync(link, 'utf8'))?.[1].trim();
  const store = target && path.resolve(tree, target);
  const points = store && fs.existsSync(path.join(store, 'gitdir')) && path.resolve(store, fs.readFileSync(path.join(store, 'gitdir'), 'utf8').trim());
  if (!points || !fs.realpathSync(store).startsWith(path.join(common, 'worktrees') + path.sep) || fs.realpathSync(path.dirname(points)) !== fs.realpathSync(tree)) {
    throw new Error(`Something tampered with the copy in ${tree}, so the race stopped.`);
  }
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

// Keeps a version the way its rival left it, on its own branch.
export function commitVersion(root, race, entry) {
  checkLink(root, entry.tree);
  git(entry.tree, ['add', '-A', '--', '.', ...LITTER]);
  if (!runGit(entry.tree, ['diff', '--cached', '--quiet']).ok) {
    git(entry.tree, [...RACE_IDENTITY, 'commit', '--no-verify', '-q', '-m', `${entry.name}: ${race.task}`.slice(0, 200)]);
  }
}

export async function finishRace(root, id, { timeoutMs } = {}) {
  const race = loadRace(root, id);
  if (readResults(race.folder)) return readResults(race.folder);
  const events = readEvents(race.folder);
  // Tests can take long, and whoever called this may not wait. What is known
  // already is kept, so calling it again carries on.
  const partly = path.join(race.folder, 'partly.json');
  const rivals = fs.existsSync(partly) ? readJson(partly) : [];
  for (const entry of race.rivals.slice(rivals.length)) {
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
    commitVersion(root, race, entry);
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
    writeJson(partly, rivals);
  }
  fs.rmSync(partly, { force: true });
  const results = { id, finishedAt: new Date().toISOString(), projectUntouched: fingerprint(root) === race.project, rivals };
  writeJson(path.join(race.folder, 'results.json'), results);
  appendEvent(race.folder, { type: 'finish' });
  return results;
}

// One row per line, because Claude Code won't pre-approve a command that holds
// JSON: split | Where is it stored? | minimalist#1 a cookie !stolen | paranoid#2 a database
// Each optional !name at the end is an attack that this choice let in.
export function parseMap(text) {
  return text.split('\n').filter((line) => line.trim()).map((line) => {
    const [result, question, ...parts] = line.split('|').map((part) => part.trim());
    const cells = {};
    for (const part of parts.filter(Boolean)) {
      const cell = /^([a-z][a-z0-9-]*)(#\d+)\s*(.*?)((?:\s*![a-z0-9-]+)*)$/.exec(part);
      if (!cell) throw new Error(`"${part}" should look like: paranoid#2 a database`);
      if (cells[cell[1]]) throw new Error(`${cell[1]} appears twice in "${question}".`);
      cells[cell[1]] = { decision: cell[1] + cell[2], label: cell[3], ...(cell[4] && { brokenBy: cell[4].split('!').map((s) => s.trim()).filter(Boolean) }) };
    }
    return { result, question, cells };
  });
}

// The map is written by the coordinating Claude, which can misread things. So
// each cell has to point at a decision that rival really logged.
export function saveMap(root, id, rows) {
  const race = loadRace(root, id);
  const attacks = readSabotage(race.folder)?.attacks || [];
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
      for (const name of cell.brokenBy || []) {
        const broke = attacks.find((a) => a.name === name)?.results[rivalId]?.outcome === 'broke';
        if (!broke) throw new Error(`${where}: "${name}" was not proven against ${rivalId}.`);
      }
      if (cell.brokenBy) cells[rivalId].brokenBy = cell.brokenBy;
    }
    if (Object.keys(cells).length < 2) throw new Error(`${where}: compare at least two rivals.`);
    return { question, result: row.result, cells };
  });
  writeJson(path.join(race.folder, 'map.json'), saved);
  appendEvent(race.folder, { type: 'map' });
  return saved;
}

export function cleanRace(root, id, { deleteBranches = false } = {}) {
  const race = loadRace(root, id);
  const duel = loadDuel(root, id);
  if (duel) cleanRace(root, duel.id, { deleteBranches });
  // A page that is still being served would keep running for nothing.
  for (const page of ['page.json', 'preview.json'].map((name) => path.join(race.folder, name))) {
    if (!fs.existsSync(page)) continue;
    try {
      process.kill(readJson(page).pid);
    } catch {
      // It has ended by itself.
    }
    fs.rmSync(page, { force: true });
  }
  removeArena(root, race.folder);
  removeBench(root, race.folder);
  for (const entry of race.rivals) {
    if (fs.existsSync(entry.tree)) git(root, ['worktree', 'remove', '--force', entry.tree]);
    // In a duel, the original's branch belongs to the race it came from.
    if (deleteBranches && !(race.parent && entry.id !== HYBRID) && runGit(root, ['show-ref', '--verify', '--quiet', `refs/heads/${entry.branch}`]).ok) git(root, ['branch', '-D', entry.branch]);
  }
  const lent = path.join(race.folder, 'lent');
  for (const dir of fs.existsSync(lent) ? fs.readdirSync(lent) : []) if (!dir.endsWith('.diff')) runGit(root, ['worktree', 'remove', '--force', path.join(lent, dir)]);
  runGit(root, ['worktree', 'prune']);
  return { id, branchesDeleted: deleteBranches };
}

// The user's decision, kept with what the jury thought at the time.
export function chooseVersion(root, id, rivalId) {
  const race = loadRace(root, id);
  const results = readResults(race.folder);
  if (!results) throw new Error('This race has not finished yet.');
  const duel = rivalId === HYBRID ? loadDuel(root, id) : null;
  const all = [...results.rivals, ...(duel && readResults(duel.folder)?.rivals.filter((r) => r.id === HYBRID) || [])];
  if (rivalId !== 'none' && all.find((r) => r.id === rivalId)?.outcome !== 'built') throw new Error(`${rivalId} has no version to choose.`);
  const file = path.join(race.folder, 'verdict.json');
  const verdict = fs.existsSync(file) ? readJson(file) : null;
  const choice = {
    rival: rivalId === 'none' ? null : rivalId,
    ...(duel && { grewFrom: duel.grewFrom }),
    juryPick: verdict?.recommended?.id ?? null,
    ruledOut: Boolean(verdict?.ruledOut.some((r) => r.id === rivalId)),
    at: new Date().toISOString(),
  };
  writeJson(path.join(race.folder, 'choice.json'), choice);
  appendEvent(race.folder, { type: 'choice', rival: choice.rival });
  return choice;
}

// Puts a version into the user's files, all of it or nothing, and leaves the
// commit to them.
export function applyVersion(root, id, rivalId) {
  const race = loadRace(root, id);
  const holder = rivalId === HYBRID ? loadDuel(root, id) : race;
  const entry = holder?.rivals.find((r) => r.id === rivalId);
  const result = holder && readResults(holder.folder)?.rivals.find((r) => r.id === rivalId);
  if (!entry || result?.outcome !== 'built') throw new Error(`${rivalId} has no version to apply.`);
  const dirty = git(root, ['status', '--porcelain', '-z', '--untracked-files=all', '--', ...result.files]).split('\0').filter(Boolean);
  if (dirty.length) throw new Error(`You have uncommitted changes in files this would touch (${dirty.map((d) => d.slice(3)).join(', ')}). Commit or put them aside first. Nothing was changed.`);
  const patch = path.join(race.folder, `${rivalId}.patch`);
  fs.writeFileSync(patch, runGit(root, ['diff', '--binary', '--no-color', '--no-ext-diff', '--no-textconv', '--full-index', race.base, entry.branch]).raw);
  const applied = runGit(root, ['apply', '--whitespace=nowarn', patch]);
  fs.rmSync(patch);
  if (!applied.ok) throw new Error(`Your project has moved on since the race, so this version no longer fits cleanly. Nothing was changed. You can still merge the branch ${entry.branch} yourself.`);
  appendEvent(race.folder, { type: 'applied', rival: rivalId });
  return { applied: rivalId, files: result.files, committed: false };
}
