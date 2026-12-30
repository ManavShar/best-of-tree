import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { cleanEnv } from '../scripts/lib/git.mjs';

export const sh = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', env: cleanEnv() }).trim();

// A tiny project with one passing test, owned by a made-up person.
export function makeProject(t, { test = 'node --test', files = {} } = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'bestoftree-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const all = {
    'package.json': JSON.stringify({ name: 'sample', type: 'module', scripts: { test } }),
    'src/greet.js': 'export const greet = (name) => `Hello ${name}`;\n',
    'test/greet.test.js': "import test from 'node:test';\nimport assert from 'node:assert';\nimport { greet } from '../src/greet.js';\ntest('greets', () => assert.equal(greet('Ada'), 'Hello Ada'));\n",
    ...files,
  };
  for (const [name, text] of Object.entries(all)) write(root, name, text);
  sh(root, 'init', '-q', '-b', 'main');
  sh(root, 'config', 'user.name', 'Private Person');
  sh(root, 'config', 'user.email', 'private@example.com');
  sh(root, 'config', 'commit.gpgsign', 'false');
  sh(root, 'add', '-A');
  sh(root, 'commit', '-q', '-m', 'first');
  return root;
}

export function write(root, name, text) {
  const file = path.join(root, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

export const TRIO = ['minimalist', 'paranoid', 'speedrunner'];
