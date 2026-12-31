import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { runGit, git, cleanEnv } from './git.mjs';
import { copyEnv } from './copies.mjs';

export const HOME = '.best-of-tree';

export function projectRoot(cwd) {
  const top = runGit(cwd, ['rev-parse', '--show-toplevel']);
  if (!top.ok) throw new Error('This folder is not a git project. A race needs git so each rival can have a separate copy.');
  const root = fs.realpathSync(top.stdout.trim());
  if (root.split(path.sep).includes(HOME)) throw new Error("You are inside a rival's copy. Run this from your own project.");
  return root;
}

export function uncommitted(root) {
  return git(root, ['status', '--porcelain', '-z', '--untracked-files=normal']).split('\0').filter(Boolean).length;
}

// A digest of everything a race must not change: commit, branch and the
// content of every uncommitted file.
export function fingerprint(root) {
  const hash = crypto.createHash('sha256');
  hash.update(git(root, ['rev-parse', 'HEAD']));
  hash.update(runGit(root, ['symbolic-ref', '-q', 'HEAD']).stdout);
  hash.update(git(root, ['diff', 'HEAD', '--binary', '--no-ext-diff', '--no-textconv']));
  const loose = git(root, ['ls-files', '--others', '--exclude-standard', '-z']).split('\0').filter(Boolean).sort();
  for (const file of loose) {
    hash.update(`\0${file}\0`);
    const full = path.join(root, file);
    try {
      const stat = fs.lstatSync(full);
      if (stat.isFile()) hash.update(fs.readFileSync(full));
      else hash.update(stat.isSymbolicLink() ? fs.readlinkSync(full) : 'other');
    } catch {
      hash.update('unreadable');
    }
  }
  return hash.digest('hex');
}

const has = (root, ...files) => files.some((file) => fs.existsSync(path.join(root, file)));
const read = (root, file) => {
  try {
    return fs.readFileSync(path.join(root, file), 'utf8');
  } catch {
    return '';
  }
};

// Written so that it works from any copy, which all lie equally deep.
function pytestIn(root) {
  if (process.platform === 'win32') return 'python -m pytest -q';
  const own = ['.venv', 'venv'].find((v) => has(root, `${v}/bin/python3`));
  return `${own ? `../../../../../${own}/bin/` : ''}python3 -m pytest -q`;
}

export function detectTestCommand(root) {
  let script = '';
  try {
    script = JSON.parse(read(root, 'package.json')).scripts?.test || '';
  } catch {
    // No package.json, or one we can't read. Try the other ecosystems.
  }
  if (script && !/no test specified/i.test(script)) {
    if (has(root, 'pnpm-lock.yaml')) return 'pnpm test';
    if (has(root, 'yarn.lock')) return 'yarn test';
    if (has(root, 'bun.lock', 'bun.lockb')) return 'bun run test';
    return 'npm test';
  }
  if (has(root, 'pytest.ini', 'conftest.py', 'tests/conftest.py') || /pytest/.test(read(root, 'pyproject.toml'))) return pytestIn(root);
  if (has(root, 'Cargo.toml')) return 'cargo test';
  if (has(root, 'go.mod')) return 'go test ./...';
  if (/^test:/m.test(read(root, 'Makefile'))) return 'make test';
  return null;
}

const TAIL = 6000;

// Runs one command to the end, or stops it and everything it started.
export function runProcess(command, { args, shell = false, cwd, env, timeoutMs }) {
  return new Promise((resolve) => {
    const started = Date.now();
    const windows = process.platform === 'win32';
    // Inherited, this makes a nested "node --test" report success when it failed.
    const own = { ...env };
    delete own.NODE_TEST_CONTEXT;
    const child = spawn(command, args || [], { cwd, shell, detached: !windows, stdio: ['ignore', 'pipe', 'pipe'], env: own });
    let tail = '';
    let stdout = '';
    let timedOut = false;
    const keep = (chunk) => {
      tail = (tail + chunk).slice(-TAIL);
    };
    child.stdout.on('data', (chunk) => {
      keep(chunk);
      stdout = (stdout + chunk).slice(-TAIL);
    });
    child.stderr.on('data', keep);
    const stop = () => {
      try {
        if (windows) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F']);
        else process.kill(-child.pid, 'SIGKILL');
      } catch {
        // Already gone.
      }
    };
    const timer = setTimeout(() => {
      timedOut = true;
      stop();
    }, timeoutMs);
    let settled = false;
    const finish = (status, exitCode = null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      stop();
      resolve({ status, exitCode, seconds: Math.round((Date.now() - started) / 100) / 10, tail, stdout });
    };
    child.on('error', (error) => {
      keep(error.message);
      finish('failed');
    });
    const done = (code) => finish(timedOut ? 'timeout' : code === 0 ? 'passed' : 'failed', code);
    child.on('close', done);
    // Something left running in the background can hold the output open for
    // ever, so don't wait long for it.
    child.on('exit', (code) => setTimeout(done, 1000, code).unref());
  });
}

export async function runTests(cwd, command, { timeoutMs = 10 * 60 * 1000 } = {}) {
  if (!command) return { status: 'none', seconds: 0, tail: '' };
  // CI=1 stops test runners from sitting in watch mode.
  const { stdout, ...run } = await runProcess(command, { shell: true, cwd, env: cleanEnv({ CI: '1', ...copyEnv(cwd) }), timeoutMs });
  return run;
}

const TEST_FILE = /(^|\/)(tests?|specs?|__tests__)\/|(^|\/)test_[^/]+\.py$|[._-](test|spec)\.[a-z]+$|_test\.(go|py|rb)$/i;
export const isTestFile = (file) => TEST_FILE.test(file);
