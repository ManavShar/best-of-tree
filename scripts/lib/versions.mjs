// Copies of the finished versions with letters instead of names.
import fs from 'node:fs';
import path from 'node:path';
import { randomInt } from 'node:crypto';
import { git, runGit } from './git.mjs';
import { linkPackages } from './copies.mjs';

export const LAB = '__sabotage__';

// Failing its own tests already proves a version is broken, unless they were
// failing before anyone started.
export function standing(race, results) {
  const brokenAlready = (r) => ['failed', 'timeout'].includes(r.tests.status) && race.baseline.status === 'passed';
  const targets = results.rivals.filter((r) => r.outcome === 'built' && !brokenAlready(r)).map((r) => r.id);
  const skipped = results.rivals.filter((r) => !targets.includes(r.id)).map((r) => ({ id: r.id, reason: r.outcome === 'built' ? 'its tests fail' : 'it built nothing' }));
  return { targets, skipped };
}

export function shuffled(list) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export const lettered = (ids) => Object.fromEntries(ids.map((id, i) => [String.fromCharCode(65 + i), id]));

export function copyVersions(root, race, letters, home) {
  const made = [];
  try {
    for (const [letter, rivalId] of Object.entries(letters)) {
      const entry = race.rivals.find((r) => r.id === rivalId);
      const tree = path.join(home, letter);
      git(root, ['worktree', 'add', '--detach', tree, entry.branch]);
      made.push(tree);
      fs.mkdirSync(path.join(tree, LAB));
      // Packages a rival installed aren't in git, but its code needs them.
      const packages = path.join(entry.tree, 'node_modules');
      // Links to the project's own packages are made anew, for this copy.
      linkPackages(root, tree);
      if (fs.existsSync(packages) && !fs.existsSync(path.join(tree, 'node_modules'))) fs.symlinkSync(packages, path.join(tree, 'node_modules'), 'junction');
    }
  } catch (error) {
    removeCopies(root, letters, home);
    throw error;
  }
}

export function removeCopies(root, letters, home) {
  for (const letter of Object.keys(letters || {})) {
    const tree = path.join(home, letter);
    if (fs.existsSync(tree)) runGit(root, ['worktree', 'remove', '--force', tree]);
  }
}
