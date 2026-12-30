import { loadRace, readEvents, readResults, readMap, readUsage, SABOTEUR } from './race.mjs';
import { readSabotage } from './sabotage.mjs';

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
    const cells = row.map((cell, i) => cell.split('\n').flatMap((part) => wrapCell(part, widths[i])));
    const height = Math.max(...cells.map((c) => c.length));
    for (let y = 0; y < height; y += 1) out.push(cells.map((c, i) => (c[y] || '').padEnd(widths[i])).join('  ').trimEnd());
    out.push('');
  }
  return out;
}

// More than four columns don't fit on a screen, so big casts get several tables.
function byRival(rivals, first, cellsOf) {
  const out = [];
  for (let i = 0; i < rivals.length; i += 4) {
    const some = rivals.slice(i, i + 4);
    const rows = [['', ...some.map((r) => r.name.toUpperCase())], ...first.map((row) => [row.head, ...some.map((r) => cellsOf(row.item, r))])];
    out.push(...table(rows, [26, ...some.map(() => 22)]));
  }
  return out;
}

const OUTCOMES = { broke: 'BROKE', held: 'held', unproven: 'not proven', 'not tried': 'not tried' };

function sabotageSection(race, sabotage, folder) {
  const out = ['WHAT THE SABOTEUR FOUND', ''];
  // An attack that never worked on anyone says nothing about anyone.
  const useful = sabotage.attacks.filter((a) => Object.values(a.results).some((r) => ['broke', 'held'].includes(r.outcome)));
  if (!useful.length) return [...out, 'Nothing it could prove.', ''];
  const rivals = race.rivals.filter((r) => !sabotage.skipped.some((s) => s.id === r.id));
  const survived = useful.filter((a) => Object.values(a.results).every((r) => r.outcome === 'held'));
  const mixed = useful.filter((a) => !survived.includes(a));
  if (mixed.length) {
    out.push(...byRival(rivals, mixed.map((item) => ({ head: item.title, item })), (attack, r) => {
      const { outcome } = attack.results[r.id];
      return outcome === 'broke' ? `BROKE (${attack.severity})` : OUTCOMES[outcome];
    }));
  } else {
    out.push('Nothing broke. Every version survived every attack.', '');
  }
  if (survived.length) out.push(`${mixed.length ? 'Everyone survived' : 'What it tried'}:`, ...survived.map((a) => `  - ${a.title}`), '');
  for (const attack of useful) {
    const broke = rivals.filter((r) => attack.results[r.id].outcome === 'broke');
    if (!broke.length) continue;
    out.push(`${attack.title}`, `  Should: ${attack.expected}`, `  Because: ${attack.because}`);
    for (const r of broke) out.push(`  ${r.name}: ${attack.results[r.id].saw || 'broke'}`);
    out.push(`  Scripts: ${attack.results[broke[0].id].proof.replace(/[^\\/]+$/, '')}`, '');
  }
  for (const s of sabotage.skipped) out.push(`${race.rivals.find((r) => r.id === s.id).name} was not attacked: ${s.reason}.`);
  const failed = sabotage.attacks.length - useful.length;
  if (failed) out.push(`${failed} more attack${failed === 1 ? '' : 's'} proved nothing and ${failed === 1 ? 'was' : 'were'} thrown out.`);
  out.push(`The race ran every script twice itself, ${sabotage.box ? 'in a locked box with no internet' : 'without a locked box, because this computer has none'}. How serious each break is, is only the Saboteur's opinion.`);
  const usage = readUsage(folder, SABOTEUR);
  if (usage) out.push(`The Saboteur used ${number(usage.newTokens)} new tokens, plus ${number(usage.cachedTokens)} re-read from cache.`);
  out.push('');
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

  const sabotage = readSabotage(race.folder);
  if (sabotage) out.push(...sabotageSection(race, sabotage, race.folder));

  const map = readMap(race.folder);
  if (map) {
    out.push('WHERE THE TIMELINES SPLIT', '');
    const splits = map.filter((r) => r.result === 'split').map((item) => ({ head: item.question, item }));
    const cell = (row, r) => {
      const mine = row.cells[r.id];
      if (!mine) return '(not logged)';
      return mine.brokenBy ? `${mine.label}\n^ saboteur got in: ${mine.brokenBy.map((name) => name.replaceAll('-', ' ')).join(', ')}` : mine.label;
    };
    if (splits.length) out.push(...byRival(race.rivals, splits, cell));
    else out.push('They didn’t. All rivals made the same choices, which suggests the task has one obvious answer.', '');
    const agreed = map.filter((r) => r.result === 'agree');
    if (agreed.length) out.push('Where they agreed:', ...agreed.map((r) => {
      const silent = race.rivals.filter((rival) => !r.cells[rival.id]).map((rival) => rival.name);
      return `  - ${r.question} ${Object.values(r.cells)[0].label}${silent.length ? ` (not logged by ${silent.join(', ')})` : ''}`;
    }), '');
  }

  const said = readEvents(race.folder).filter((e) => e.type === 'say');
  if (said.length) {
    out.push('OVERHEARD', '');
    for (const e of said) out.push(`  ${race.rivals.find((r) => r.id === e.rival)?.name || 'The Saboteur'}: "${e.text}"`);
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
