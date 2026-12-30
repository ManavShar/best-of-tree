// The user's bet on who the jury will recommend. Nothing is staked. The point is
// to find out which of your reasons for liking a version can be trusted.
import fs from 'node:fs';
import path from 'node:path';
import { HOME } from './project.mjs';
import { loadRace, listRaces, readEvents, readResults, readJson, writeJson, appendEvent, decisionsOf } from './race.mjs';
import { readSabotage } from './sabotage.mjs';
import { readVerdictFile } from './jury.mjs';
import { outcomeOf } from '../../ui/model.js';

export const REASONS = {
  sturdy: 'It will hold up best',
  simple: 'It is the simplest',
  fits: 'It fits the project best',
  gut: 'Gut feeling',
};

const betFile = (folder) => path.join(folder, 'bet.json');
export const readBet = (folder) => (fs.existsSync(betFile(folder)) ? readJson(betFile(folder)) : null);

// Once an attack has been proven or a verdict given, it's no longer a guess.
const locked = (folder) => Boolean(readSabotage(folder) || readVerdictFile(folder));
const opened = (folder) => readEvents(folder).some((e) => e.type === 'bets');

const judgedRaces = (root) => listRaces(root).map((id) => ({ id, folder: path.join(root, HOME, 'races', id) })).map((r) => ({ ...r, verdict: readVerdictFile(r.folder) })).filter((r) => r.verdict);

// How each rival has done with juries in this project.
export function formOf(root, exceptId) {
  const form = {};
  for (const { id, verdict, folder } of judgedRaces(root)) {
    if (id === exceptId) continue;
    for (const { id: rival } of loadRace(root, path.basename(folder)).rivals) {
      const f = (form[rival] ||= { judged: 0, picked: 0, ruledOut: 0 });
      f.judged += 1;
      if (verdict.recommended?.id === rival) f.picked += 1;
      if (verdict.ruledOut.some((r) => r.id === rival)) f.ruledOut += 1;
    }
  }
  return form;
}

// Everything is worked out from the races themselves, so there is no second
// place for the numbers to be wrong.
export function recordOf(root) {
  const bets = judgedRaces(root).flatMap(({ id, folder, verdict }) => {
    const bet = readBet(folder);
    if (!bet?.rival) return [];
    const race = loadRace(root, id);
    return [{ race: id, task: race.task, rival: bet.rival, name: race.rivals.find((r) => r.id === bet.rival).name, why: bet.why, outcome: outcomeOf(verdict, bet.rival) }];
  });
  const tally = (list) => ({ won: list.filter((b) => b.outcome === 'won').length, of: list.filter((b) => b.outcome !== 'open').length });
  let streak = 0;
  let best = 0;
  for (const { outcome } of bets) {
    if (outcome === 'won') streak += 1;
    if (outcome === 'lost') streak = 0;
    best = Math.max(best, streak);
  }
  const by = (key) => Object.fromEntries([...new Set(bets.map((b) => b[key]))].filter(Boolean).map((k) => [k, tally(bets.filter((b) => b[key] === k))]));
  return { ...tally(bets), streak, best, byReason: by('why'), byRival: by('rival'), bets };
}

// Opens the betting and gives the facts to bet on. No opinions: the user is
// supposed to use their own judgement.
export function openBets(root, id) {
  const race = loadRace(root, id);
  const { folder } = race;
  const results = readResults(folder);
  if (!results) throw new Error('Finish the race first.');
  if (locked(folder)) throw new Error('It is too late to bet on this race.');
  const running = results.rivals.filter((r) => r.outcome === 'built');
  if (running.length < 2) throw new Error('There are not enough versions to bet on.');
  if (!opened(folder)) appendEvent(folder, { type: 'bets' });
  const form = formOf(root, id);
  const decisions = decisionsOf(folder);
  const { bets, ...record } = recordOf(root);
  return {
    race: id,
    reasons: REASONS,
    rivals: running.map((r) => ({
      id: r.id,
      name: r.name,
      tests: r.tests.status,
      size: `+${r.added} -${r.removed} lines`,
      decisions: decisions.filter((d) => d.rival === r.id).map((d) => `${d.question} ${d.choice}`),
      juriesHere: form[r.id] ? `picked in ${form[r.id].picked} of ${form[r.id].judged}` : 'first time in front of a jury here',
    })),
    yourRecord: record,
  };
}

export function placeBet(root, id, rivalId, why) {
  const { folder } = loadRace(root, id);
  if (!opened(folder)) throw new Error('Betting has not been opened for this race.');
  if (locked(folder)) throw new Error('It is too late to bet on this race.');
  if (readBet(folder)) throw new Error('There is already a bet on this race, and it stands.');
  const none = rivalId === 'none';
  if (!none && readResults(folder).rivals.find((r) => r.id === rivalId)?.outcome !== 'built') throw new Error(`${rivalId} has no version to bet on.`);
  if (!none && why !== undefined && !Object.hasOwn(REASONS, why)) throw new Error(`"--why" must be one of ${Object.keys(REASONS).join(', ')}.`);
  const bet = { rival: none ? null : rivalId, why: none ? null : why ?? null };
  writeJson(betFile(folder), bet);
  appendEvent(folder, { type: 'bet', ...bet });
  return bet;
}

// The attacks and the verdict don't wait for somebody who has walked away.
export function closeBets(root, id) {
  const { folder } = loadRace(root, id);
  if (opened(folder) && !readBet(folder) && !locked(folder)) placeBet(root, id, 'none');
}

// What to say about the bet once the jury is done.
export function settled(root, id) {
  const { folder } = loadRace(root, id);
  const bet = readBet(folder);
  const verdict = readVerdictFile(folder);
  if (!bet?.rival || !verdict) return null;
  const { bets, ...record } = recordOf(root);
  return { ...bet, outcome: outcomeOf(verdict, bet.rival), record };
}
