import { loadRace, readEvents, readResults, readMap, readUsage, decisionsOf, SABOTEUR, JURORS } from './race.mjs';
import { readSabotage, readVersions } from './sabotage.mjs';
import { learnedFrom } from './view.mjs';
import { loadDuel, partNotes, readOld } from './hybrid.mjs';
import { readVerdictFile } from './jury.mjs';
import { settled, REASONS } from './bets.mjs';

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

// Once the jury has ruled, its word replaces the Saboteur's.
const rulingOn = (verdict, attack, rivalId) => verdict?.rulings.find((r) => r.attack === attack.name && r.rival === rivalId);
const dismissed = (verdict, attack, rivalId) => rulingOn(verdict, attack, rivalId)?.ruling === 'dismissed';

const oldTrick = (folder, attack) => attack.kind !== 'other' && (readVersions(folder)?.tricks || []).includes(attack.kind);

function sabotageSection(race, sabotage, verdict, folder) {
  const out = ['WHAT THE SABOTEUR FOUND', ''];
  // An attack that never worked on anyone says nothing about anyone.
  const useful = sabotage.attacks.filter((a) => Object.values(a.results).some((r) => ['broke', 'held'].includes(r.outcome)));
  if (!useful.length) return [...out, 'Nothing it could prove.', ''];
  const rivals = race.rivals.filter((r) => !sabotage.skipped.some((s) => s.id === r.id));
  const survived = useful.filter((a) => Object.values(a.results).every((r) => r.outcome === 'held'));
  const mixed = useful.filter((a) => !survived.includes(a));
  if (mixed.length) {
    out.push(...byRival(rivals, mixed.map((item) => ({ head: `${oldTrick(folder, item) ? 'Old trick: ' : ''}${item.title}`, item })), (attack, r) => {
      const { outcome } = attack.results[r.id];
      if (outcome !== 'broke') return OUTCOMES[outcome];
      if (dismissed(verdict, attack, r.id)) return 'held (jury threw the break out)';
      return `BROKE (${rulingOn(verdict, attack, r.id)?.ruling || attack.severity})`;
    }));
  } else {
    out.push('Nothing broke. Every version survived every attack.', '');
  }
  if (survived.length) out.push(`${mixed.length ? 'Everyone survived' : 'What it tried'}:`, ...survived.map((a) => `  - ${learnedFrom(race, readVersions(folder), a) ? 'Old trick, and they’ve learned: ' : oldTrick(folder, a) ? 'Old trick: ' : ''}${a.title}`), '');
  for (const attack of useful) {
    const broke = rivals.filter((r) => attack.results[r.id].outcome === 'broke' && !dismissed(verdict, attack, r.id));
    if (!broke.length) continue;
    out.push(`${attack.title}`, `  Should: ${attack.expected}`, `  Because: ${attack.because}`);
    for (const r of broke) out.push(`  ${r.name}: ${attack.results[r.id].saw || 'broke'}`);
    out.push(`  Scripts: ${attack.results[broke[0].id].proof.replace(/[^\\/]+$/, '')}`, '');
  }
  for (const s of sabotage.skipped) out.push(`${race.rivals.find((r) => r.id === s.id).name} was not attacked: ${s.reason}.`);
  const failed = sabotage.attacks.length - useful.length;
  if (failed) out.push(`${failed} more attack${failed === 1 ? '' : 's'} proved nothing and ${failed === 1 ? 'was' : 'were'} thrown out.`);
  out.push(`The race ran every script twice itself, ${sabotage.box ? 'in a locked box with no internet' : 'without a locked box, because this computer has none'}.${verdict?.rulings.length ? '' : ' How serious each break is, is only the Saboteur\'s opinion.'}`);
  const usage = readUsage(folder, SABOTEUR);
  if (usage) out.push(`The Saboteur used ${number(usage.newTokens)} new tokens, plus ${number(usage.cachedTokens)} re-read from cache.`);
  out.push('');
  return out;
}

const nameIn = (race, rivalId) => race.rivals.find((r) => r.id === rivalId).name;

// Both jurors often make the same point. Say it once, and say that both did.
export function mergePoints(jurors, rivalId) {
  const merged = [];
  const near = (a, b) => {
    const [fileA, lineA] = a.split(/:(?=[^:]*$)/);
    const [fileB, lineB] = b.split(/:(?=[^:]*$)/);
    return a === b || (fileA === fileB && Math.abs(Number(lineA) - Number(lineB)) <= 2);
  };
  jurors.forEach((juror, seat) => {
    for (const point of juror.points.filter((p) => p.rival === rivalId)) {
      const twin = merged.find((m) => m.side === point.side && m.seat !== seat && !m.both && m.cite !== 'tests' && near(m.cite, point.cite));
      if (twin) twin.both = true;
      else merged.push({ ...point, seat });
    }
  });
  const rank = (p) => (p.side === 'for' ? 0 : 2) + (p.both ? 0 : 1);
  return merged.sort((a, b) => rank(a) - rank(b));
}

function jurySection(race, verdict, folder, attacked) {
  const out = ['THE JURY', ''];
  if (!attacked) out.push('Nobody attacked these versions, so the jury had only the code and the tests to go on.', '');
  for (const r of verdict.ruledOut) out.push(`RULED OUT: ${nameIn(race, r.id)}, because ${r.reason}.`);
  if (verdict.ruledOut.length) out.push('');

  if (verdict.recommended) {
    const { id, margin } = verdict.recommended;
    const how = { clear: 'Both jurors agreed, and neither thought it was close.', close: verdict.jurors.length > 1 ? 'Both jurors picked it, but it was close.' : 'Only one juror gave a verdict, so take this as one opinion.', 'only one left': 'It is the only one left standing.' }[margin];
    out.push(`THE JURY RECOMMENDS: ${nameIn(race, id).toUpperCase()}`, `  ${how}`, '');
  } else if (verdict.split.length) {
    out.push(`THE JURY IS SPLIT between ${verdict.split.map((s) => nameIn(race, s)).join(' and ')}.`, '');
  } else {
    out.push('THE JURY RECOMMENDS NONE OF THEM. Every version has a serious problem.', '');
  }

  verdict.jurors.forEach((j, i) => out.push(`Juror ${i + 1} ranked them: ${j.ranking.map((r) => nameIn(race, r)).join(', ')}.`, `  "${j.why}"`));
  if (verdict.jurors.length) out.push('');
  for (const rival of race.rivals) {
    const points = mergePoints(verdict.jurors, rival.id);
    if (!points.length) continue;
    out.push(rival.name, ...points.map((p) => `  ${p.side === 'for' ? '+' : '-'} ${p.point} [${p.cite}]${p.both ? ' (both jurors)' : ''}`), '');
  }
  const doubts = verdict.rulings.filter((r) => r.ruling === 'dismissed' || !r.agreed);
  if (doubts.length) {
    out.push('On the breaks:', ...doubts.map((r) => `  ${r.title}, against ${nameIn(race, r.rival)}: ${r.ruling === 'dismissed' ? 'thrown out' : r.ruling}${r.agreed ? '' : ' (the jurors disagreed, so the milder ruling counts)'}. ${r.why}`), '');
  }
  if (verdict.jurors.length) out.push('The jurors worked separately, without names, and read the versions in opposite orders. They are AI too, so this is advice. The choice is yours.');
  const usage = JURORS.map((j) => readUsage(folder, j)).filter(Boolean);
  if (usage.length) out.push(`The jury used ${number(usage.reduce((n, u) => n + u.newTokens, 0))} new tokens, plus ${number(usage.reduce((n, u) => n + u.cachedTokens, 0))} re-read from cache.`);
  out.push('');
  return out;
}

function hybridSection(race, duel) {
  const out = ['THE HYBRID', '', `Grew from ${nameIn(race, duel.grewFrom).replace(/^The /, 'the ')}'s version.`, ''];
  const notes = partNotes(duel.folder);
  for (const part of duel.parts) {
    const note = notes.filter((n) => n.part === part.number).at(-1);
    out.push(`  ${part.number}. ${part.text}${part.from ? ` (from ${nameIn(race, part.from).replace(/^The /, 'the ')})` : ''}`, `     ${note ? `${note.did[0].toUpperCase()}${note.did.slice(1)}: ${note.how}${note.file ? ` [${note.file}]` : ''}` : 'Nobody said what became of this.'}`);
  }
  out.push('');
  const old = readOld(duel.folder);
  if (!old) return [...out, 'It has not been checked yet.', ''];
  const list = (title, test) => {
    const found = old.attacks.filter(test);
    if (found.length) out.push(title, ...found.map((a) => `  - ${a.title}${a.saw ? ` (${a.saw})` : ''}`));
  };
  if (old.attacks.length) out.push('The attacks from the race, run against it again:');
  list('Weak spots that are closed:', (a) => a.before === 'broke' && a.after === 'held');
  list('STILL OPEN:', (a) => a.before === 'broke' && a.after === 'broke');
  list('NEWLY BROKEN, the original held:', (a) => a.before === 'held' && a.after === 'broke');
  list('Could not be checked:', (a) => a.after === 'unproven');
  const fine = old.attacks.filter((a) => a.before === 'held' && a.after === 'held').length;
  if (fine) out.push(`Still holding: ${fine}.`);
  out.push('', `Tests: ${{ passed: 'pass', failed: 'FAIL', timeout: 'did not finish', none: 'none' }[old.tests]}. Compared with the original: ${plural(old.grown.files, 'file')}, +${old.grown.added} -${old.grown.removed} lines.`, '');
  const sabotage = readSabotage(duel.folder);
  const verdict = readVerdictFile(duel.folder);
  if (duel.quick) out.push('This was a quick hybrid: no new attacks and no jury, so nobody has judged whether the mix is good code.', '');
  if (sabotage) out.push('THE DUEL: THE HYBRID AGAINST THE ORIGINAL', '', ...sabotageSection(duel, { ...sabotage, attacks: sabotage.attacks.filter((a) => !a.again) }, verdict, duel.folder));
  if (verdict) out.push(...jurySection(duel, verdict, duel.folder, Boolean(sabotage)));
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
  const verdict = readVerdictFile(race.folder);
  if (sabotage) out.push(...sabotageSection(race, sabotage, verdict, race.folder));
  if (verdict) out.push(...jurySection(race, verdict, race.folder, Boolean(sabotage)));

  const bet = settled(root, id);
  if (bet) {
    const { record } = bet;
    const how = { won: 'You called it.', lost: 'Not this time.', open: 'The jury left it undecided, so it doesn’t count either way.' }[bet.outcome];
    out.push('YOUR BET', '', `${nameIn(race, bet.rival)}${bet.why ? ` ("${REASONS[bet.why]}")` : ''}. ${how}`, `Your record here: ${record.won} of ${record.of}${record.streak > 1 ? `, ${record.streak} in a row` : ''}.`, '');
  }

  const map = readMap(race.folder);
  if (map) {
    out.push('WHERE THE TIMELINES SPLIT', '');
    const splits = map.filter((r) => r.result === 'split').map((item) => ({ head: item.question, item }));
    const cell = (row, r) => {
      const mine = row.cells[r.id];
      if (!mine) return '(not logged)';
      const real = (mine.brokenBy || []).filter((name) => !dismissed(verdict, { name }, r.id));
      return real.length ? `${mine.label}\n^ saboteur got in: ${real.map((name) => name.replaceAll('-', ' ')).join(', ')}` : mine.label;
    };
    if (splits.length) out.push(...byRival(race.rivals, splits, cell));
    else out.push('They didn’t. All rivals made the same choices, which suggests the task has one obvious answer.', '');
    const agreed = map.filter((r) => r.result === 'agree');
    if (agreed.length) out.push('Where they agreed:', ...agreed.map((r) => {
      const silent = race.rivals.filter((rival) => !r.cells[rival.id]).map((rival) => rival.name);
      return `  - ${r.question} ${Object.values(r.cells)[0].label}${silent.length ? ` (not logged by ${silent.join(', ')})` : ''}`;
    }), '');
  }

  const duel = loadDuel(root, id);
  if (duel) out.push(...hybridSection(race, duel));

  const recalled = decisionsOf(race.folder).filter((d) => d.memory);
  if (recalled.length) {
    const about = (d) => race.rivals.find((r) => r.id === d.rival).memories.find((m) => m.key === d.memory).kind;
    out.push('LEARNED FROM EARLIER RACES', '', ...recalled.map((d) => `  ${nameIn(race, d.rival)}, about ${about(d)}: ${d.question} ${d.choice}`), '');
  }

  const said = readEvents(race.folder).filter((e) => e.type === 'say');
  if (said.length) {
    out.push('OVERHEARD', '');
    const speaker = (e) => race.rivals.find((r) => r.id === e.rival)?.name || (e.rival === SABOTEUR ? 'The Saboteur' : 'A juror');
    for (const e of said) out.push(`  ${speaker(e)}: "${e.text}"`);
    const letters = readVersions(race.folder)?.letters;
    if (letters && said.some((e) => e.rival === SABOTEUR)) out.push('', `  (To the Saboteur, ${Object.entries(letters).map(([letter, rivalId]) => `${letter} was ${nameIn(race, rivalId).replace(/^The /, 'the ')}`).join(', ')}.)`);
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
