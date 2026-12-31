// Writes a GitHub issue for somebody who has something to say, and leaves the
// sending to them. Nothing in here talks to the internet.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { HOME, projectRoot } from './project.mjs';
import { listRaces, loadRace, readEvents, readResults } from './race.mjs';
import { readVersions } from './sabotage.mjs';
import { cleanedFor } from './share.mjs';

const NEW_ISSUE = 'https://github.com/ManavShar/best-of-tree/issues/new';
const manifest = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '.claude-plugin', 'plugin.json');
const said = (command, args) => /\d+\.\d+[.\d]*/.exec(spawnSync(command, args, { encoding: 'utf8', timeout: 5000, shell: process.platform === 'win32' }).stdout || '')?.[0] || 'not found';

// How far the last race got, in numbers and fixed words only.
function lastRace(root) {
  const id = listRaces(root).at(-1);
  if (!id) return ['No race here yet'];
  const race = loadRace(root, id);
  const events = readEvents(race.folder);
  const results = readResults(race.folder);
  const did = (type) => events.some((e) => e.type === type);
  const steps = [['finish', 'collected'], ['sabotage', 'attacked'], ['verdict', 'judged'], ['map', 'mapped'], ['choice', 'decided'], ['applied', 'applied']].filter(([type]) => did(type)).map(([, word]) => word);
  return [
    `Last race: ${race.rivals.length} rivals, ${steps.join(', ') || 'never collected'}`,
    `Tests before it: ${race.baseline.status}${results ? `, after it: ${results.rivals.map((r) => r.tests.status).join(', ')}` : ''}`,
    `Calls the guard refused: ${events.filter((e) => e.type === 'blocked').length}`,
    ...(readVersions(race.folder) ? [`Locked box: ${readVersions(race.folder).box || 'none'}`] : []),
  ];
}

export function draftFeedback(cwd, words) {
  const text = String(words || '').trim();
  if (!text) throw new Error('There is nothing to say yet.');
  let root = null;
  try {
    root = projectRoot(cwd);
  } catch {
    // Feedback is welcome from anywhere.
  }
  const races = root && fs.existsSync(path.join(root, HOME)) ? listRaces(root) : [];
  const facts = [
    `Best of Tree ${JSON.parse(fs.readFileSync(manifest, 'utf8')).version}`,
    `Claude Code ${said('claude', ['--version'])}, Node ${process.versions.node}, git ${said('git', ['--version'])}`,
    `${{ darwin: 'macOS', linux: 'Linux', win32: 'Windows' }[process.platform] || process.platform} ${os.release().split('-')[0]}, ${process.arch}`,
    ...(root ? lastRace(root) : ['Not in a git project']),
  ];
  const { title, body } = cleanedFor(root || cwd, races.slice(-1), (clean) => {
    const own = clean(text);
    const first = own.split('\n')[0];
    return { title: first.length > 80 ? `${first.slice(0, 79).trimEnd()}…` : first, body: `${own}\n\n---\n\n${facts.map((f) => `- ${f}`).join('\n')}` };
  });
  // Browsers and GitHub both give up on very long addresses.
  const link = (b) => `${NEW_ISSUE}?title=${encodeURIComponent(title)}&body=${encodeURIComponent(b)}`;
  const whole = link(body);
  return { title, body, link: whole.length <= 7500 ? whole : link('The text was too long for a link. Please paste it here.'), pasteItYourself: whole.length > 7500 };
}
