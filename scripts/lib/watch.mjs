// Opens a race's page, and saves it for later.
import fs from 'node:fs';
import path from 'node:path';
import { openPage, renderPage, startServer } from './page.mjs';
import { buildView } from './view.mjs';
import { KINDS } from './memory.mjs';
import { raceFolder, readJson, writeJson } from './race.mjs';
import { makeShareable } from './share.mjs';

const told = (url, open) => {
  const opened = open && openPage(url);
  return { url, opened, note: opened ? 'The page is open in the browser.' : open ? 'No browser could be opened here. If this is not the computer the user sits at, the link will not work for them, but the saved page at the end will.' : 'Not opened, as asked. Give the user the link.' };
};

async function answers(url) {
  try {
    return (await fetch(url, { signal: AbortSignal.timeout(1500) })).ok;
  } catch {
    return false;
  }
}

async function serveOnce(root, id, what, open) {
  const note = path.join(raceFolder(root, id), `${what === 'live' ? 'page' : 'preview'}.json`);
  // One page per race: ask for it twice and you get the same one.
  if (fs.existsSync(note)) {
    const { url } = readJson(note);
    if (await answers(url)) return told(url, open);
  }
  return told(await startServer([what, root, id], root), open);
}
export const watchRace = (root, id, { open }) => serveOnce(root, id, 'live', open);
export const watchDemo = async ({ open }) => told(await startServer(['demo'], process.cwd()), open);

export function savePage(root, id) {
  const file = path.join(raceFolder(root, id), 'race.html');
  const view = buildView(root, id);
  // This file is about one race, so it leaves out what happened in others.
  view.record.bets = [];
  view.memories = Object.fromEntries(Object.entries(view.memories).map(([rival, list]) => [rival, list.map((m) => ({ ...m, ...(!KINDS[m.key] && { kind: KINDS.other }), examples: [] }))]));
  fs.writeFileSync(file, renderPage(view, { mode: 'saved' }).html);
  return file;
}

const fileName = (task) => `best-of-tree-${task.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40).replace(/-$/, '') || 'race'}`;

// Makes the replay and shows it to the user only. Sending it on is up to them.
export async function previewReplay(root, id, { hide, open }) {
  const folder = raceFolder(root, id);
  const html = path.join(folder, 'replay.html');
  const notes = path.join(folder, 'replay.json');
  // If this one can't be made, an older one mustn't be mistaken for it.
  fs.rmSync(html, { force: true });
  fs.rmSync(notes, { force: true });
  const { data, removed, check, weaknesses } = makeShareable(root, id, { hide });
  const review = { removed, check, weaknesses, name: fileName(data.task) };
  fs.writeFileSync(html, renderPage(data, { mode: 'replay' }).html);
  writeJson(notes, { view: data, review });
  const page = await serveOnce(root, id, 'preview', open);
  return { file: html, removed, weaknesses, check: check.map(({ kind, word, times, sentence }) => ({ kind, word, times, sentence: sentence.slice(0, 160) })).slice(0, 25), more: Math.max(0, check.length - 25), preview: page };
}
