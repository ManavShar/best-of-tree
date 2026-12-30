#!/usr/bin/env node
// Runs in the background and serves one race page: serve.mjs <root> <race>,
// or serve.mjs demo.
import fs from 'node:fs';
import path from 'node:path';
import { readDemo, servePage } from './lib/page.mjs';
import { buildView, isOver } from './lib/view.mjs';
import { raceFolder, writeJson } from './lib/race.mjs';

const [root, race] = process.argv.slice(2);
if (root === 'demo') {
  const view = readDemo();
  const { url } = await servePage(() => ({ view, over: true }), { mode: 'demo' });
  console.log(url);
} else {
  const note = path.join(raceFolder(root, race), 'page.json');
  const { url } = await servePage(() => {
    const view = buildView(root, race);
    return { view, over: isOver(view) };
  }, { onEnd: () => fs.rmSync(note, { force: true }) });
  writeJson(note, { url, pid: process.pid });
  console.log(url);
}
