import { loadRace, readEvents, readResults, readMap } from './race.mjs';

const number = (n) => n.toLocaleString('en-US');
const ORIGINALS = {
  passed: 'The original versions of those tests still pass, so nothing was hidden.',
  failed: 'WARNING: the original versions of those tests FAIL on this code. Check whether that was intended.',
  timeout: 'The original versions of those tests did not finish in time.',
  none: 'There was no test command, so the originals could not be rerun.',
};
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function testsLine(result, race) {
  const words = {
    passed: 'tests pass',
    failed: race.baseline.status === 'failed' ? 'tests fail (they also failed before the race)' : 'tests FAIL',
    timeout: 'tests did not finish in time',
    none: 'no tests were run',
  };
  return words[result.tests.status];
}

export function wrapCell(text, width) {
  const lines = [''];
  for (let word of text.split(' ')) {
    while (word.length > width) {
      if (lines.at(-1)) lines.push('');
      lines[lines.length - 1] = word.slice(0, width);
      word = word.slice(width);
      lines.push('');
    }
    const joined = lines.at(-1) ? `${lines.at(-1)} ${word}` : word;
    if (joined.length <= width) lines[lines.length - 1] = joined;
    else lines.push(word);
  }
  return lines;
}

function table(rows, widths) {
  const out = [];
  for (const row of rows) {
    const cells = row.map((cell, i) => wrapCell(cell, widths[i]));
    const height = Math.max(...cells.map((c) => c.length));
    for (let y = 0; y < height; y += 1) out.push(cells.map((c, i) => (c[y] || '').padEnd(widths[i])).join('  ').trimEnd());
    out.push('');
  }
  return out;
}

export function report(root, id) {
  const race = loadRace(root, id);
  const results = readResults(race.folder);
  if (!results) throw new Error('This race has not finished yet.');
  const out = [`BEST OF TREE`, `Task: ${race.task}`, ''];

  for (const r of results.rivals) {
    out.push(`${r.name.toUpperCase()}`);
    if (r.outcome !== 'built') {
      out.push(`  ${r.outcome === 'missing' ? 'Its folder is gone, so there is nothing to compare.' : 'Changed nothing.'}`, '');
      continue;
    }
    out.push(`  ${testsLine(r, race)}, ${plural(r.files.length, 'file')}, +${r.added} -${r.removed} lines${r.minutes === null ? '' : `, ${r.minutes} min`}`);
    if (r.usage) out.push(`  ${number(r.usage.newTokens)} new tokens, plus ${number(r.usage.cachedTokens)} re-read from cache`);
    if (r.stage !== 'done') out.push(`  Never logged "done" (last stage: ${r.stage}). Check it is complete.`);
    if (r.changedTests.length) out.push(`  Edited existing test files: ${r.changedTests.join(', ')}`, `  ${ORIGINALS[r.originalTests]}`);
    out.push(`  Branch: ${r.branch}`, '');
  }

  const map = readMap(race.folder);
  if (map) {
    out.push('WHERE THE TIMELINES SPLIT', '');
    const widths = [26, ...race.rivals.map(() => 22)];
    const rows = [['', ...race.rivals.map((r) => r.name.toUpperCase())]];
    const line = (row) => [row.question, ...race.rivals.map((r) => row.cells[r.id]?.label || '(not logged)')];
    rows.push(...map.filter((r) => r.result === 'split').map(line));
    if (rows.length > 1) out.push(...table(rows, widths));
    else out.push('They didn’t. All rivals made the same choices, which suggests the task has one obvious answer.', '');
    const agreed = map.filter((r) => r.result === 'agree');
    if (agreed.length) out.push('Where they agreed:', ...agreed.map((r) => `  - ${r.question} ${Object.values(r.cells)[0].label}`), '');
  }

  const said = readEvents(race.folder).filter((e) => e.type === 'say');
  if (said.length) {
    out.push('OVERHEARD', '');
    for (const e of said) out.push(`  ${race.rivals.find((r) => r.id === e.rival).name}: "${e.text}"`);
    out.push('');
  }

  if (results.rivals.some((r) => !r.guarded)) {
    out.push('WARNING: the guard that keeps rivals in their own folders did not see every rival. Check that hooks are turned on in Claude Code.');
  }
  out.push(
    results.projectUntouched
      ? 'Your project is exactly as it was before the race.'
      : 'Your project changed while the race was running. If that wasn’t you, look at it before going on.',
  );
  return out.join('\n');
}
