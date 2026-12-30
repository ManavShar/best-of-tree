import test from 'node:test';
import assert from 'node:assert/strict';
import { loadRivals, parseRival } from '../scripts/lib/rivals.mjs';

test('all eight rivals load and clash with rivals that exist', () => {
  const all = loadRivals();
  assert.deepEqual(all.map((r) => r.id), ['architect', 'champion', 'craftsman', 'gambler', 'minimalist', 'old-timer', 'paranoid', 'speedrunner']);
  const ids = new Set(all.map((r) => r.id));
  for (const rival of all) {
    assert.ok(rival.clashes.length, rival.id);
    for (const other of rival.clashes) assert.ok(ids.has(other) && other !== rival.id, `${rival.id} clashes with ${other}`);
    for (const heading of ['How you decide', 'What you refuse to do', 'How you talk']) assert.ok(rival.character.includes(`## ${heading}`), `${rival.id}: ${heading}`);
    assert.match(rival.color, /^#[0-9A-F]{6}$/i);
  }
});

test('a rival file with something missing says what', () => {
  assert.throws(() => parseRival('x', 'no details'), /starts with a ---/);
  assert.throws(() => parseRival('x', '---\nname: X\nshines: y\n---\nhi'), /missing "belief"/);
});
