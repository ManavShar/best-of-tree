// A locked box for attack scripts: they can read the computer, but can only
// write in the one version they attack and can only talk to localhost.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runProcess } from './project.mjs';
import { copyEnv, pythonFor } from './copies.mjs';

// Attack scripts get these variables and nothing else, so tokens and keys in
// the user's environment never reach them.
const KEEP = ['PATH', 'LANG', 'LC_ALL', 'SystemRoot', 'JAVA_HOME', 'GOROOT', 'VIRTUAL_ENV', 'RUSTUP_HOME', 'CARGO_HOME', 'PYENV_ROOT', 'NVM_DIR'];
function bareEnv(scratch) {
  const env = { HOME: scratch, TMPDIR: scratch, TMP: scratch, TEMP: scratch, CI: '1' };
  for (const key of KEEP) if (process.env[key]) env[key] = process.env[key];
  return env;
}

// Places that hold keys, or that lead out of the box.
const home = os.homedir();
const PRIVATE = ['.ssh', '.aws', '.gnupg', '.kube', '.docker', '.claude', '.config/gcloud', '.config/gh', '.netrc', '.npmrc'].map((p) => path.join(home, p));
const SOCKETS = ['/run/docker.sock', '/var/run/docker.sock', '/run/podman/podman.sock', '/run/containerd/containerd.sock'];

function bubblewrap(folder, scratch, argv) {
  const args = ['--ro-bind', '/', '/', '--dev', '/dev', '--proc', '/proc'];
  const seen = new Set();
  for (const target of [...PRIVATE, ...SOCKETS, '/run/user']) {
    if (!fs.existsSync(target)) continue;
    const real = fs.realpathSync(target);
    if (seen.has(real)) continue;
    seen.add(real);
    if (fs.statSync(real).isDirectory()) args.push('--tmpfs', real);
    else args.push('--ro-bind', '/dev/null', real);
  }
  args.push('--bind', folder, folder, '--bind', scratch, scratch);
  // This file tells git which project the folder belongs to.
  const link = path.join(folder, '.git');
  if (fs.existsSync(link)) args.push('--ro-bind', link, link);
  args.push('--unshare-net', '--unshare-pid', '--unshare-ipc', '--die-with-parent', '--new-session', '--chdir', folder, '--', ...argv);
  return ['bwrap', args];
}

function seatbelt(folder, scratch, argv) {
  const q = JSON.stringify;
  const profile = [
    '(version 1)',
    '(allow default)',
    '(deny network*)',
    '(allow network-bind (local ip "localhost:*"))',
    '(allow network-inbound (local ip "localhost:*"))',
    '(allow network-outbound (remote ip "localhost:*"))',
    '(deny appleevent-send)',
    '(deny file-write*)',
    `(allow file-write* (subpath ${q(folder)}) (subpath ${q(scratch)}) (literal "/dev/null") (literal "/dev/tty") (literal "/dev/stdout") (literal "/dev/stderr"))`,
    `(deny file-write* (literal ${q(path.join(folder, '.git'))}))`,
    `(deny file-read* ${PRIVATE.map((p) => `(subpath ${q(p)})`).join(' ')})`,
  ].join('\n');
  return ['/usr/bin/sandbox-exec', ['-p', profile, ...argv]];
}

const BOXES = { bubblewrap, seatbelt };

export async function runBoxed(box, folder, argv, { timeoutMs = 30_000 } = {}) {
  const scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'bestoftree-box-')));
  try {
    if (argv[0] === 'python3') argv = [pythonFor(folder), ...argv.slice(1)];
    const [file, args] = box ? BOXES[box](fs.realpathSync(folder), scratch, argv) : [argv[0], argv.slice(1)];
    return await runProcess(file, { args, cwd: folder, env: { ...bareEnv(scratch), ...copyEnv(folder) }, timeoutMs });
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

// Having the program isn't enough: some systems install it but forbid its use.
// So try to escape, and only trust a box that stops us.
export async function findBox(near) {
  const candidate = { linux: 'bubblewrap', darwin: 'seatbelt' }[process.platform];
  if (!candidate) return null;
  const base = fs.realpathSync(fs.mkdtempSync(path.join(near, 'box-check-')));
  const inside = path.join(base, 'inside');
  const outside = path.join(base, 'escaped');
  fs.mkdirSync(inside);
  const script = `const fs=require('fs');fs.writeFileSync('ok','1');try{fs.writeFileSync(${JSON.stringify(outside)},'1')}catch{}`;
  try {
    const run = await runBoxed(candidate, inside, ['node', '-e', script], { timeoutMs: 10_000 });
    return run.status === 'passed' && fs.existsSync(path.join(inside, 'ok')) && !fs.existsSync(outside) ? candidate : null;
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
}
