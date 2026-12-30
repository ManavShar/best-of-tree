// Thin git layer. The hermetic environment and injectable-runner idea are
// adapted from ECC (MIT, Affaan Mustafa). See THIRD_PARTY_NOTICES.md.
import { spawnSync } from 'node:child_process';
import { devNull } from 'node:os';

// If these leak in (for example when run inside a git hook), git would ignore
// the folder we point it at and act on another repository.
const INHERITED = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_PREFIX', 'GIT_OBJECT_DIRECTORY'];

export function cleanEnv(extra = {}) {
  const env = { ...process.env, ...extra };
  for (const key of INHERITED) delete env[key];
  return env;
}

export function runGit(cwd, args, { timeoutMs } = {}) {
  // The project's own git hooks must not fire for our throwaway copies.
  const result = spawnSync('git', ['-c', `core.hooksPath=${devNull}`, ...args], {
    cwd,
    timeout: timeoutMs,
    maxBuffer: 64 * 1024 * 1024,
    env: cleanEnv({ GIT_TERMINAL_PROMPT: '0' }),
  });
  return {
    ok: result.status === 0,
    raw: result.stdout || Buffer.alloc(0),
    stdout: result.stdout?.toString('utf8') || '',
    stderr: result.stderr?.toString('utf8') || (result.error ? result.error.message : ''),
  };
}

export function git(cwd, args) {
  const result = runGit(cwd, args);
  if (!result.ok) throw new Error(`git ${args[0]} failed: ${result.stderr.trim() || 'unknown error'}`);
  return result.stdout;
}

// Rival commits use a fixed identity, so a race never writes the user's name
// or email into history and never asks for a signing key.
export const RACE_IDENTITY = [
  '-c', 'user.name=Best of Tree',
  '-c', 'user.email=bestoftree@localhost',
  '-c', 'commit.gpgsign=false',
];
