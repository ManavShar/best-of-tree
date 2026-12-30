// What rivals, the Saboteur and the jury write down during a race.
import { SABOTEUR, JURORS, loadRace, readEvents, readResults, appendEvent } from './race.mjs';
import { ATTACK_NAME, readVersions, readSabotage, missingScripts, attacksOf } from './sabotage.mjs';
import { KINDS as ATTACK_KINDS, recentJokes } from './memory.mjs';
import { HYBRID, partNotes } from './hybrid.mjs';
import { checkCitation, lettersIn, outstanding, readBench, readVerdictFile } from './jury.mjs';

export const STAGES = ['planning', 'building', 'testing', 'done', 'stuck'];
export const LIMITS = { title: 70, expected: 160, because: 240, question: 140, choice: 200, over: 200, why: 400, file: 200, text: 240, point: 260, how: 240 };

// Notes end up in terminals and web pages, so control characters are removed.
export function clean(value, limit) {
  const text = String(value ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]+/g, ' ').trim();
  if (text.length <= limit) return text;
  // Cut between words when there is a space near the end.
  const cut = text.slice(0, limit - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > limit * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

export function parseNotes(text) {
  const trimmed = text.trim();
  if (!trimmed) throw new Error('There were no notes to log.');
  if (trimmed.startsWith('[')) return JSON.parse(trimmed);
  return trimmed.split('\n').filter((line) => line.trim()).map((line) => JSON.parse(line));
}

const need = (event, note, keys, where, what) => {
  for (const key of keys) {
    event[key] = clean(note[key], LIMITS[key]);
    if (!event[key]) throw new Error(`${where}: ${what} needs "${key}".`);
  }
};
const oneOf = (note, key, options, where) => {
  if (!options.includes(note[key])) throw new Error(`${where}: "${key}" must be one of ${options.join(', ')}.`);
  return note[key];
};

// How each kind of note is checked before it is kept.
const KINDS = {
  stage: (note, event, where) => {
    event.stage = oneOf(note, 'stage', STAGES, where);
  },
  say: (note, event, where) => need(event, note, ['text'], where, 'a line'),
  decision: (note, event, where, { race, who }) => {
    need(event, note, ['question', 'choice', 'why'], where, 'a decision');
    for (const key of ['over', 'file']) event[key] = clean(note[key], LIMITS[key]);
    if (note.memory) {
      const given = race.rivals.find((r) => r.id === who).memories || [];
      if (!given.some((m) => m.key === note.memory)) throw new Error(`${where}: "memory" must be one that your brief gave you${given.length ? `: ${given.map((m) => m.key).join(', ')}` : ', and it gave you none'}.`);
      event.memory = note.memory;
    }
  },
  part: (note, event, where, { race }) => {
    event.part = oneOf(note, 'part', race.parts.map((p) => p.number), where);
    event.did = oneOf(note, 'did', ['taken', 'adapted', 'left out'], where);
    need(event, note, ['how'], where, 'a part');
    event.file = clean(note.file, LIMITS.file);
  },
  attack: (note, event, where, { race }) => {
    if (!ATTACK_NAME.test(note.name || '')) throw new Error(`${where}: "name" must look like: minus-three-mugs`);
    event.name = note.name;
    if (race.parent && readSabotage(loadRace(race.root, race.parent).folder)?.attacks.some((a) => a.name === note.name)) throw new Error(`${where}: "${note.name}" has been tried already. Find something new.`);
    event.severity = oneOf(note, 'severity', ['serious', 'minor'], where);
    event.kind = oneOf(note, 'kind', Object.keys(ATTACK_KINDS), where);
    need(event, note, ['title', 'expected', 'because'], where, 'an attack');
  },
  ruling: (note, event, where, { folder, who }) => {
    const { breaks } = readBench(folder)[who];
    event.attack = oneOf(note, 'attack', Object.keys(breaks), where);
    event.versions = lettersIn(note.versions);
    const wrong = event.versions.filter((letter) => !breaks[event.attack].includes(letter));
    if (!event.versions.length || wrong.length) throw new Error(`${where}: "versions" must be among those it broke: ${breaks[event.attack].join(', ')}.`);
    event.ruling = oneOf(note, 'ruling', ['serious', 'minor', 'dismissed'], where);
    need(event, note, ['why'], where, 'a ruling');
  },
  point: (note, event, where, { folder, who }) => {
    event.version = oneOf(note, 'version', Object.keys(readBench(folder)[who].letters), where);
    event.side = oneOf(note, 'side', ['for', 'against'], where);
    need(event, note, ['point'], where, 'a point');
    try {
      event.cite = checkCitation(folder, who, event.version, note.cite);
    } catch (error) {
      throw new Error(`${where}: ${error.message}`);
    }
  },
  verdict: (note, event, where, { folder, who }) => {
    const all = Object.keys(readBench(folder)[who].letters);
    event.ranking = lettersIn(note.ranking);
    if (event.ranking.length !== all.length || new Set(event.ranking).size !== all.length || event.ranking.some((l) => !all.includes(l))) {
      throw new Error(`${where}: "ranking" must list every version once, best first: ${all.join(',')}.`);
    }
    event.margin = oneOf(note, 'margin', ['clear', 'close'], where);
    need(event, note, ['why'], where, 'a verdict');
  },
};

// Who may write what, and when their part is over.
function roleOf(race, who) {
  const over = () => {
    throw new Error('This part of the race is already finished.');
  };
  if (who === SABOTEUR) {
    if (!readVersions(race.folder)) throw new Error('The Saboteur has not been called yet.');
    if (readSabotage(race.folder)) over();
    return ['stage', 'attack', 'say'];
  }
  if (JURORS.includes(who)) {
    if (!readBench(race.folder)?.[who]) throw new Error('The jury has not been called yet.');
    if (readVerdictFile(race.folder)) over();
    return ['stage', 'ruling', 'point', 'verdict', 'say'];
  }
  if (!race.rivals.some((r) => r.id === who)) throw new Error(`${who} is not in this race.`);
  if (readResults(race.folder)) over();
  if (race.parent) {
    if (who !== HYBRID) throw new Error('This version is finished. Only the hybrid is being built.');
    return ['stage', 'part', 'say'];
  }
  return ['stage', 'decision', 'say'];
}

export function logNotes(root, id, who, notes) {
  const race = loadRace(root, id);
  const types = roleOf(race, who);
  // Check everything first, so one bad note means none are kept.
  const events = notes.map((note, index) => {
    const where = `Note ${index + 1}`;
    if (!types.includes(note?.type)) throw new Error(`${where}: "type" must be one of ${types.join(', ')}.`);
    const event = { type: note.type, rival: who };
    KINDS[note.type](note, event, where, { race, folder: race.folder, who });
    return event;
  });
  const reply = [];
  const older = events.some((e) => e.type === 'say') ? recentJokes(root, id) : [];
  for (const event of events) {
    const twin = event.type === 'say' && sameJoke(event.text, [...readEvents(race.folder).filter((e) => e.type === 'say').map((e) => e.text), ...older]);
    if (twin) reply.push(`Someone already joked about ${twin}, here or in an earlier race, so that line was not saved. Find something of your own, or say nothing.`);
    else appendEvent(race.folder, event);
  }
  if (who === SABOTEUR) {
    const missing = missingScripts(race.folder);
    reply.push(missing.length ? `Still to write: ${missing.join(', ')}.` : `${attacksOf(race.folder).length} attack(s) logged, each with a script for every version.`);
  } else if (JURORS.includes(who)) {
    const left = outstanding(race.folder, who);
    reply.push(left.length ? `Still to do: ${left.join('; ')}.` : 'Your part is complete.');
  } else if (who === HYBRID && race.parent) {
    const left = race.parts.filter((p) => !partNotes(race.folder).some((n) => n.part === p.number)).map((p) => p.number);
    reply.push(left.length ? `Still to report: part ${left.join(', ')}.` : 'Every part is reported.');
  } else {
    reply.push(`Race news: ${raceNews(race, who).join(' ')}`);
  }
  return reply;
}

// Rivals read the same code, so they notice the same oddities and tell the same
// joke. Two lines count as one joke if they share a name from the code, or most
// of their longer words.
const DULL = new Set('about after again already also another anyone because been before being could does done down each even every from have here into just like more most much nobody only other over really still than that their them then there these they thing this those were what when where which while will with would your'.split(' '));
export function sameJoke(text, earlier) {
  const names = (t) => new Set((t.match(/\b[a-z]+(?:[A-Z]\w*|_\w+|\d\w*)\b/g) || []).map((w) => w.toLowerCase()));
  const words = (t) => new Set((t.toLowerCase().match(/[a-z]{4,}/g) || []).filter((w) => !DULL.has(w)));
  for (const other of earlier) {
    const name = [...names(text)].find((n) => names(other).has(n));
    if (name) return name;
    const mine = words(text);
    const theirs = words(other);
    const shared = [...mine].filter((w) => theirs.has(w));
    if (shared.length >= 3 && shared.length >= Math.min(mine.size, theirs.size) / 2) return `"${shared[0]}"`;
  }
  return null;
}

// Only stages are shared between rivals. Sharing decisions would make them copy
// or avoid each other, and the comparison would mean nothing.
export function raceNews(race, exceptId) {
  const latest = {};
  for (const event of readEvents(race.folder)) if (event.type === 'stage') latest[event.rival] = event.stage;
  return race.rivals
    .filter((r) => r.id !== exceptId)
    .map((r) => {
      const stage = latest[r.id];
      if (!stage) return `${r.name} hasn't started.`;
      return stage === 'done' ? `${r.name} is done.` : `${r.name} is ${stage}.`;
    });
}

