// Everything the page may know about a race, and nothing else: no code, no
// folder names, and no word from a juror until both have decided.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { HOME } from './project.mjs';
import { JURORS, SABOTEUR, loadRace, readEvents, readResults, readMap, readUsage, readJson } from './race.mjs';
import { readSabotage, readVersions } from './sabotage.mjs';
import { readVerdictFile } from './jury.mjs';
import { mergePoints } from './report.mjs';
import { KINDS, memoriesOf } from './memory.mjs';
import { HYBRID, loadDuel, readOld } from './hybrid.mjs';
import { REASONS, formOf, readBet, recordOf } from './bets.mjs';

// Notes are written by AI and sometimes hold a full path. Keep the end of it.
function cleaner(root) {
  const inside = new RegExp(`(?:[^\\s"'\`]*[\\\\/])?${HOME.replace('.', '\\.')}[\\\\/]races[\\\\/][^\\s"'\`\\\\/]+[\\\\/](?:trees|arena|jury)[\\\\/](?:juror-\\d[\\\\/])?[^\\s"'\`\\\\/]+[\\\\/]?`, 'g');
  const text = (value) => value.replace(inside, '').split(root + path.sep).join('').split(root).join('the project').split(os.homedir()).join('~');
  const walk = (value) => {
    if (typeof value === 'string') return text(value);
    if (Array.isArray(value)) return value.map(walk);
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v)]));
    return value;
  };
  return walk;
}

const pick = (from, keys) => Object.fromEntries(keys.filter((k) => from[k] !== undefined).map((k) => [k, from[k]]));

// Everyone held against an old trick, and somebody who had been warned was there.
export const learnedFrom = (race, versions, attack) => (versions?.tricks || []).includes(attack.kind)
  && Object.values(attack.results).every((r) => r.outcome === 'held')
  && race.rivals.some((r) => attack.results[r.id] && (r.memories || []).some((m) => m.key === attack.kind));

// What each rival was reminded of in this race, and how it stands today.
function memoriesFor(root, race) {
  const now = memoriesOf(root);
  return Object.fromEntries(race.rivals.map((r) => [r.id, (r.memories || []).map((m) => {
    const own = now.find((x) => x.owner === r.id && x.key === m.key);
    return { ...pick(m, ['key', 'kind', 'shared', 'broken', 'examples', 'imported']), heldSince: own?.heldSince ?? null };
  })]));
}

// The hybrid of a race, and what happened to it, as events for the same page.
function graftOf(root, race, zero) {
  const duel = loadDuel(root, race.id);
  if (!duel) return { graft: null, events: [] };
  const { folder } = duel;
  const [old, sabotage, verdict] = [readOld(folder), readSabotage(folder), readVerdictFile(folder)];
  const done = readResults(folder)?.rivals.find((r) => r.id === HYBRID);
  const events = [];
  const held = [];
  for (const event of readEvents(folder)) {
    const add = (type, more = {}) => events.push({ at: Math.max(0, Date.parse(event.at) - zero), type, ...more });
    if (event.type === 'say') {
      // The same rules as in the race: no jokes that give the result away.
      if (event.rival === SABOTEUR && !events.some((e) => e.type === 'graft-struck')) held.push(event.text);
      else if (!JURORS.includes(event.rival)) add('say', { rival: event.rival, text: event.text });
      else if (verdict) add('say', { juror: JURORS.indexOf(event.rival) + 1, text: event.text });
    } else if (event.rival === HYBRID && event.type === 'stage') add('graft-stage', { stage: event.stage });
    else if (event.type === 'part') add('graft-part', pick(event, ['part', 'did', 'how', 'file']));
    else if (event.type === 'start') add('graft');
    else if (event.type === 'rechecked') add('graft-checked');
    else if (event.type === 'called') add('graft-called', { who: event.who });
    else if (event.type === 'sabotage') {
      add('graft-struck');
      for (const text of held.splice(0)) add('say', { rival: SABOTEUR, text });
    } else if (event.type === 'verdict' && !event.rival) add('graft-verdict');
  }
  return {
    events,
    graft: {
      base: duel.grewFrom,
      quick: duel.quick,
      parts: duel.parts.map((p) => pick(p, ['number', 'kind', 'attack', 'from', 'text'])),
      result: old && { outcome: 'built', tests: old.tests, ...old.grown, tokens: done?.usage?.newTokens ?? null, branch: duel.rivals.find((r) => r.id === HYBRID).branch },
      old: (old?.attacks || []).map((a) => pick(a, ['name', 'title', 'expected', 'part', 'before', 'after', 'saw', 'thrownOut'])),
      attacks: (sabotage?.attacks || []).filter((a) => !a.again).map((a) => ({ ...pick(a, ['name', 'title', 'expected', 'because', 'severity']), results: Object.fromEntries(Object.entries(a.results).map(([rival, r]) => [rival, pick(r, ['outcome', 'saw'])])) })),
      verdict: verdict && {
        winner: verdict.recommended?.id ?? null,
        margin: verdict.recommended?.margin ?? null,
        ruledOut: verdict.ruledOut,
        rulings: verdict.rulings,
        jurors: verdict.jurors.map((j) => ({ seat: JURORS.indexOf(j.juror) + 1, ...pick(j, ['ranking', 'margin', 'why', 'points']) })),
      },
    },
  };
}

export function buildView(root, id) {
  const race = loadRace(root, id);
  const { folder } = race;
  const results = readResults(folder);
  const sabotage = readSabotage(folder);
  const verdict = readVerdictFile(folder);
  const map = readMap(folder);
  const choiceFile = path.join(folder, 'choice.json');
  const choice = fs.existsSync(choiceFile) ? readJson(choiceFile) : null;
  const versions = readVersions(folder);
  const zero = Date.parse(race.startedAt);

  const counts = {};
  const events = [];
  let last = 0;
  // The Saboteur's jokes give away what broke, so they wait for the results.
  const held = [];
  for (const event of readEvents(folder)) {
    const at = Math.max(0, Date.parse(event.at) - zero);
    last = Math.max(last, at);
    const add = (more) => events.push({ at, type: event.type, ...more });
    if (event.rival === SABOTEUR && event.type === 'say' && !events.some((e) => e.type === 'sabotage')) {
      if (sabotage) held.push(event.text);
      continue;
    }
    const juror = JURORS.indexOf(event.rival) + 1;
    if (juror) {
      // A verdict ends a juror's part. What it says stays hidden until then.
      if (event.type === 'verdict') add({ type: 'decided', juror });
      else if (event.type === 'say' && verdict) add({ juror, text: event.text });
      continue;
    }
    if (event.type === 'decision') {
      counts[event.rival] = (counts[event.rival] || 0) + 1;
      add({ id: `${event.rival}#${counts[event.rival]}`, ...pick(event, ['rival', 'question', 'choice', 'over', 'why', 'file', 'memory']) });
    } else if (event.type === 'attack') add(pick(event, ['name', 'title', 'expected', 'because', 'severity']));
    else if (['start', 'stage', 'say', 'called', 'finish', 'sabotage', 'verdict', 'map', 'choice', 'applied', 'bets', 'bet'].includes(event.type)) add(pick(event, ['rival', 'stage', 'text', 'who', 'why']));
    if (event.type === 'sabotage') for (const text of held.splice(0)) events.push({ at, type: 'say', rival: SABOTEUR, text });
  }
  // Races recorded before the page existed have no note of when the map came.
  if (map && !events.some((e) => e.type === 'map')) {
    const after = events.findIndex((e) => e.type === 'choice');
    events.splice(after < 0 ? events.length : after, 0, { at: after < 0 ? last : events[after].at, type: 'map' });
  }

  const { graft, events: grown } = graftOf(root, race, zero);
  if (grown.length) {
    events.push(...grown);
    events.sort((a, b) => a.at - b.at);
  }

  const view = {
    id: race.id,
    task: race.task,
    startedAt: zero,
    testsBefore: race.baseline.status,
    rivals: race.rivals.map((r) => ({ ...pick(r, ['id', 'name', 'belief', 'color', 'sign']), ...(['you', 'project'].includes(r.from) && { added: true }) })),
    memories: memoriesFor(root, race),
    events,
    results: results && Object.fromEntries(results.rivals.map((r) => [r.id, {
      ...pick(r, ['outcome', 'added', 'removed', 'minutes', 'changedTests', 'originalTests', 'branch', 'stage']),
      files: r.files.length,
      tests: r.tests.status,
      tokens: r.usage?.newTokens ?? null,
    }])),
    untouched: results?.projectUntouched ?? null,
    sabotage: sabotage && {
      box: Boolean(sabotage.box),
      skipped: sabotage.skipped,
      letters: versions?.letters ?? {},
      tokens: readUsage(folder, SABOTEUR)?.newTokens ?? null,
      attacks: sabotage.attacks.map((a) => ({
        ...pick(a, ['name', 'title', 'expected', 'because', 'severity']),
        ...(KINDS[a.kind] && a.kind !== 'other' && { kind: KINDS[a.kind], old: (versions?.tricks || []).includes(a.kind), learned: learnedFrom(race, versions, a) }),
        results: Object.fromEntries(Object.entries(a.results).map(([rival, r]) => [rival, pick(r, ['outcome', 'saw'])])),
      })),
    },
    map,
    verdict: verdict && {
      ...pick(verdict, ['rulings', 'ruledOut', 'recommended', 'split']),
      attacked: Boolean(sabotage),
      jurors: verdict.jurors.map((j) => ({ ...pick(j, ['ranking', 'margin', 'why', 'points']), seat: JURORS.indexOf(j.juror) + 1 })),
      points: Object.fromEntries(race.rivals.map((r) => [r.id, mergePoints(verdict.jurors, r.id).map((p) => pick(p, ['side', 'point', 'cite', 'both']))])),
      tokens: JURORS.reduce((sum, j) => sum + (readUsage(folder, j)?.newTokens || 0), 0) || null,
    },
    bet: readBet(folder),
    reasons: REASONS,
    form: formOf(root, id),
    record: recordOf(root),
    choice: choice && pick(choice, ['rival', 'juryPick', 'ruledOut']),
    graft,
  };
  return cleaner(root)(view);
}

// Nothing more is coming once the user has decided.
// A hybrid that is started after the choice opens the race again.
export const isOver = (view) => view.events.filter((e) => e.type === 'choice' || e.type.startsWith('graft')).at(-1)?.type === 'choice';
