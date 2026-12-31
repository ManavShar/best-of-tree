// A copy of a project lives inside that project, so it finds the installed
// packages by itself. But packages that are installed as links lead back to the
// original code, and then the tests of a copy would quietly test the original.
import fs from 'node:fs';
import path from 'node:path';
import { runGit } from './git.mjs';
import { HOME, isTestFile, runTests } from './project.mjs';

const isLink = (file) => {
  try {
    return fs.lstatSync(file).isSymbolicLink();
  } catch {
    return false;
  }
};
const namesIn = (dir) => {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((n) => !n.startsWith('.')).flatMap((n) => (n.startsWith('@') ? fs.readdirSync(path.join(dir, n)).map((m) => path.join(n, m)) : [n]));
};

// JavaScript projects with several packages: node_modules/@shop/cart is a link
// to packages/cart. Each copy gets links of its own that lead to its own code.
export function linkPackages(root, tree) {
  const folders = runGit(root, ['ls-files', '-z', '--', 'package.json', '**/package.json']).stdout.split('\0').filter(Boolean).map((f) => path.dirname(f));
  for (const folder of folders) {
    const installed = path.join(root, folder, 'node_modules');
    const own = path.join(tree, folder, 'node_modules');
    if (!fs.existsSync(installed) || fs.existsSync(own) || !fs.existsSync(path.join(tree, folder))) continue;
    for (const name of namesIn(installed)) {
      const from = path.join(installed, name);
      const real = isLink(from) && fs.existsSync(from) ? path.relative(root, fs.realpathSync(from)) : '';
      const inside = real && !real.startsWith('..') && !path.isAbsolute(real) && !real.split(path.sep).some((p) => p === 'node_modules' || p === HOME) && fs.existsSync(path.join(tree, real));
      // Packages at the top are found from inside the copy anyway. The ones that
      // belong to a single package aren't, so those are passed on.
      if (!inside && folder === '.') continue;
      const to = path.join(own, name);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.symlinkSync(inside ? path.join(tree, real) : fs.realpathSync(from), to, 'junction');
    }
  }
}

const isPython = (folder) => ['pyproject.toml', 'setup.py', 'setup.cfg'].some((f) => fs.existsSync(path.join(folder, f)));

// Python projects are often installed with "pip install -e", which leads to the
// original. What stands in PYTHONPATH is found first.
export function copyEnv(folder) {
  if (!isPython(folder)) return {};
  const own = [...(fs.existsSync(path.join(folder, 'src')) ? [path.join(folder, 'src')] : []), folder];
  return { PYTHONPATH: [...own, ...(process.env.PYTHONPATH ? [process.env.PYTHONPATH] : [])].join(path.delimiter) };
}

// The same for a person or an agent who types the command.
export function typed(folder, command) {
  if (!command || process.platform === 'win32' || !isPython(folder)) return command;
  return `PYTHONPATH="${fs.existsSync(path.join(folder, 'src')) ? '$PWD/src:' : ''}$PWD" ${command}`;
}

// The project's own Python, if it has one that nobody has switched on.
export function pythonFor(folder) {
  const parts = path.resolve(folder).split(path.sep);
  const at = parts.lastIndexOf(HOME);
  const root = at > 0 ? parts.slice(0, at).join(path.sep) : folder;
  return ['.venv', 'venv'].map((v) => path.join(root, v, 'bin', 'python3')).find((p) => fs.existsSync(p)) || 'python3';
}

const SOURCE = /\.(?:[cm]?[jt]sx?|vue|svelte|py|rb|go|rs|java|kts?|swift|php|cs|c|cc|cpp|h|hpp|ex|exs|scala|dart|lua)$/i;
const SETTINGS = /(?:^|\/)(?:conftest\.py|setup\.py|[^/]*(?:config|rc)\.[a-z]+|gulpfile[^/]*|gruntfile[^/]*|build\.rs)$/i;

// Breaks all code in a throwaway copy and runs the tests. If they still pass,
// they aren't looking at the copy, and nothing they say about it counts.
export async function testsNoticeChanges(tree, command, seconds) {
  const files = runGit(tree, ['ls-files', '-z']).stdout.split('\0').filter((f) => SOURCE.test(f) && !SETTINGS.test(f) && !isTestFile(f));
  const broken = files.map((f) => path.join(tree, f)).filter((f) => fs.existsSync(f) && !isLink(f));
  if (!broken.length) return null;
  for (const file of broken) fs.appendFileSync(file, '\n)) this is not code ((\n');
  const run = await runTests(tree, command, { timeoutMs: Math.max(20_000, seconds * 1500) });
  if (run.status === 'timeout') return null;
  return run.status !== 'passed';
}
