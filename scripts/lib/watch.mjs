// Opens a race's page, and saves it for later.
import fs from 'node:fs';
import path from 'node:path';
import { openPage, renderPage, startServer } from './page.mjs';
import { buildView } from './view.mjs';
import { raceFolder, readJson } from './race.mjs';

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

export async function watchRace(root, id, { open }) {
  const note = path.join(raceFolder(root, id), 'page.json');
  // One page per race: ask for it twice and you get the same one.
  if (fs.existsSync(note)) {
    const { url } = readJson(note);
    if (await answers(url)) return told(url, open);
  }
  return told(await startServer([root, id], root), open);
}
export const watchDemo = async ({ open }) => told(await startServer(['demo'], process.cwd()), open);

export function savePage(root, id) {
  const file = path.join(raceFolder(root, id), 'race.html');
  const view = buildView(root, id);
  // This file is about one race, so it leaves out what you bet on in others.
  view.record.bets = [];
  fs.writeFileSync(file, renderPage(view, { mode: 'saved' }).html);
  return file;
}
