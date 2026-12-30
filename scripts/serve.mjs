#!/usr/bin/env node
// Runs in the background and serves one page: serve.mjs live <root> <race>,
// serve.mjs preview <root> <race>, or serve.mjs demo.
import fs from 'node:fs';
import path from 'node:path';
import { readDemo, servePage } from './lib/page.mjs';
import { buildView, isOver } from './lib/view.mjs';
import { raceFolder, readJson, writeJson } from './lib/race.mjs';

const [what, root, race] = process.argv.slice(2);
if (what === 'demo') {
  const view = readDemo();
  const { url } = await servePage(() => ({ view, over: true }), { mode: 'replay' });
  console.log(url);
} else {
  const folder = raceFolder(root, race);
  const note = path.join(folder, `${what === 'live' ? 'page' : 'preview'}.json`);
  const live = () => {
    const view = buildView(root, race);
    return { view, over: isOver(view) };
  };
  // Read each time, so making the replay again only needs a reload.
  const preview = () => ({ ...readJson(path.join(folder, 'replay.json')), replay: fs.readFileSync(path.join(folder, 'replay.html'), 'utf8'), over: true });
  const { url } = await servePage(what === 'live' ? live : preview, { mode: what, onEnd: () => fs.rmSync(note, { force: true }) });
  writeJson(note, { url, pid: process.pid });
  console.log(url);
}
