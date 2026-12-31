import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { makeProject, write, TRIO } from './helpers.mjs';
import { startRace, finishRace } from '../scripts/lib/race.mjs';
import { logNotes } from '../scripts/lib/notes.mjs';
import { draftFeedback } from '../scripts/lib/feedback.mjs';

test('feedback is a draft with the facts that help, and nothing about the project', async (t) => {
  const root = makeProject(t);
  const race = await startRace({ cwd: root, task: 'secret plans for Falcon', rivals: TRIO, test: '' });
  logNotes(root, race.id, 'paranoid', [{ type: 'decision', question: 'Which?', choice: 'the hush-hush way', why: 'x' }]);
  write(race.rivals[0].tree, 'src/x.js', 'export const x = 1;\n');
  await finishRace(root, race.id);
  const { title, body, link, pasteItYourself } = draftFeedback(root, `It stopped after the race\nPrivate Person (private@example.com) saw this in ${root}/src/greet.js with password=hunter2222`);
  assert.equal(title, 'It stopped after the race');
  for (const secret of ['Private', 'example.com', root, 'greet.js', 'hunter2222', 'Falcon', 'hush-hush', race.id]) assert.ok(!`${body}${decodeURIComponent(link)}`.includes(secret), secret);
  assert.match(body, /- Best of Tree \d+\.\d+\.\d+\n- Claude Code .*, Node \d+/);
  assert.match(body, /- Last race: 3 rivals, collected\n- Tests before it: none, after it: none, none, none/);
  assert.ok(link.startsWith('https://github.com/ManavShar/best-of-tree/issues/new?title=It%20stopped'));
  assert.equal(pasteItYourself, false);
});

test('it works without a project or a race, and says when a link would be too long', (t) => {
  assert.match(draftFeedback(os.tmpdir(), 'Lovely').body, /Not in a git project/);
  assert.match(draftFeedback(makeProject(t), 'Lovely').body, /No race here yet/);
  const long = draftFeedback(os.tmpdir(), `Long\n${'word '.repeat(3000)}`);
  assert.ok(long.pasteItYourself && long.link.length < 7500 && long.body.length > 10_000);
  assert.throws(() => draftFeedback(path.resolve('.'), '  '), /nothing to say/);
});
