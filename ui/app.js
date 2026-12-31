import { stateAt, nowLine, pace, layout, ease, mixSamples, bare, list, statusOf, headline } from './model.js';
import { sign, useDrawings } from './symbols.js';
import { LOOKS, drawStrike } from './looks.js';
import { drawPoster } from './poster.js';

const $ = (id) => document.getElementById(id);
const still = matchMedia('(prefers-reduced-motion: reduce)');
const LOOK_NAMES = { tree: 'Glowing tree', space: 'Space', transit: 'Transit map', ink: 'Ink on paper' };

// Everything shown goes through here as plain text, never as markup.
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'on') for (const [name, run] of Object.entries(value)) node.addEventListener(name, run);
    else if (key === 'vars') for (const [name, v] of Object.entries(value)) node.style.setProperty(name, v);
    else node.setAttribute(key === 'cls' ? 'class' : key, value === true ? '' : value);
  }
  node.append(...children.flat(3).filter((c) => c !== null && c !== undefined && c !== false && c !== ''));
  return node;
}

const { mode, view: loaded, review } = JSON.parse($('data').textContent);
// Somebody else's race, watched from the start, with a bet of your own.
const replay = mode === 'replay' || mode === 'preview';
let view = loaded;
useDrawings(view.rivals);
let count = replay ? 1 : view.events.length;
let state = stateAt(view, count);
let look = 'tree';
let scene = null;
let before = null;
let moved = { at: -1e9, for: 1 };
let playing = false;
let nextAt = performance.now() + 1600;
let waits = pace(view);
let gone = false;
let reading = false;
let judgedAt = -1e9;
let struckAt = -1e9;
let hushing;
let hand = null;
let lastCall = 0;
let openPanel = null;
const anim = {};
const seconds = () => performance.now() / 1000;
// The hybrid is drawn and talked about like a rival, but it never raced.
const everyone = () => (state.graft ? [...state.rivals, state.graft.rival] : state.rivals);
const rivalOf = (id) => everyone().find((r) => r.id === id);

// ------------------------------------------------------------ remembering the look

function savedLook() {
  try {
    const cookie = /(?:^|; )bot_look=(\w+)/.exec(document.cookie)?.[1];
    return cookie || localStorage.getItem('bot_look');
  } catch {
    return null;
  }
}
function keepLook(name) {
  // A cookie, because every race runs on a new port and storage is kept per port.
  try {
    document.cookie = `bot_look=${name}; path=/; max-age=31536000; samesite=strict`;
    localStorage.setItem('bot_look', name);
  } catch {
    // Private windows may refuse. The look still changes, it just isn't kept.
  }
}
function setLook(name, keep = true) {
  look = Object.hasOwn(LOOKS, name) ? name : 'tree';
  document.documentElement.dataset.look = look;
  for (const input of $('looks').querySelectorAll('input')) input.checked = input.value === look;
  if (keep) keepLook(look);
  arrange(0);
  paintSky();
  if (review) showReview();
}

// ------------------------------------------------------------ arranging

const small = matchMedia('(max-width: 640px)');
function arrange(duration = 900) {
  const stage = $('stage');
  if (reading || !stage.clientWidth) return;
  const style = LOOKS[look];
  document.documentElement.toggleAttribute('data-tiny', small.matches);
  const room = (zoom) => ({ width: stage.clientWidth / zoom, height: stage.clientHeight / zoom, up: style.up, rope: small.matches ? Math.min(3.4, style.rope) : style.rope, lines: style.lines, tiny: small.matches });
  let next = layout(state, room(1));
  // A little smaller is better than cut off, but never too small to read.
  const zoom = small.matches ? 1 : Math.min(1, Math.max(0.8, Math.min(stage.clientHeight / next.H, stage.clientWidth / next.W)));
  if (zoom < 1) next = layout(state, room(zoom));
  next.zoom = zoom;
  const now = performance.now();
  const travel = still.matches ? 0 : duration;
  // If the picture changes size, start from where things are on the screen.
  const scale = scene ? scene.zoom / zoom : 1;
  const grown = (p) => ({ x: p.x * scale, y: p.y * scale });
  before = scene && travel ? {
    strands: Object.fromEntries(scene.strands.map((s) => [s.id, currentPoints(s, now).map(grown)])),
    nodes: Object.fromEntries(scene.nodes.map((n) => [n.key, grown(currentAt(n, now))])),
    root: grown(scene.trunk?.root || scene.root),
    crotch: grown(scene.trunk?.crotch || scene.crotch),
  } : null;
  if (scale !== 1) {
    $('marks').classList.add('jump');
    for (const entry of marks.values()) if (entry.x !== undefined) place(entry, entry.x * scale, entry.y * scale);
  }
  moved = { at: now, for: Math.max(1, travel) };
  scene = next;
  for (const strand of scene.strands) Object.assign(strand, { from: before?.strands[strand.id] });
  $('scene').style.zoom = zoom;
  $('scene').style.width = `${scene.W}px`;
  $('scene').style.height = `${scene.H}px`;
  $('marks').style.setProperty('--move', `${travel}ms`);
  $('marks').style.setProperty('--label', `${scene.label}px`);
  $('marks').style.setProperty('--apart', `${scene.tight - 8}px`);
  const art = $('art');
  const ratio = sharpness();
  if (art.width !== Math.round(scene.W * ratio) || art.height !== Math.round(scene.H * ratio)) {
    art.width = Math.round(scene.W * ratio);
    art.height = Math.round(scene.H * ratio);
  }
  // Always, because a new zoom can change this while the pixel count stays put.
  art.style.width = `${scene.W}px`;
  art.style.height = `${scene.H}px`;
  if (scale !== 1) {
    // Reading a size makes the browser take the jump before the journey starts.
    void $('marks').offsetWidth;
    $('marks').classList.remove('jump');
  }
  placeMarks();
  draw(now);
}
const sharpness = () => Math.min(2, devicePixelRatio || 1) * scene.zoom;
const progress = (now) => ease(Math.min(1, (now - moved.at) / moved.for));
const currentPoints = (strand, now) => mixSamples(strand.from, strand.samples, progress(now));
function currentAt(node, now) {
  const from = node.from;
  const t = progress(now);
  return from && t < 1 ? { x: from.x + (node.x - from.x) * t, y: from.y + (node.y - from.y) * t } : { x: node.x, y: node.y };
}

// Marks are kept between arrangements, so a decision travels to its new place
// instead of vanishing and coming back.
const marks = new Map();
function mark(key, build, aliases = []) {
  let entry = marks.get(key);
  if (!entry) {
    const old = aliases.find((a) => marks.has(a) && !marks.get(a).used);
    if (old) {
      entry = marks.get(old);
      marks.delete(old);
      entry.node.replaceChildren();
    } else {
      entry = { node: el('div', { cls: 'mark new' }) };
      $('marks').append(entry.node);
    }
    marks.set(key, entry);
  }
  entry.used = true;
  build(entry);
  return entry;
}
function place(entry, x, y) {
  entry.x = x;
  entry.y = y;
  entry.node.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
}

function placeMarks() {
  for (const entry of marks.values()) entry.used = false;
  const fresh = [];
  for (const node of scene.nodes) {
    node.from = before && (node.decisions?.map((d) => before.nodes[d]).find(Boolean) || before.nodes[node.key]);
    const entry = mark(`node:${node.key}`, (e) => {
      const color = node.rivals.length === 1 ? rivalOf(node.rivals[0]).color : 'var(--shared)';
      const dead = state.judged && node.rivals.every((id) => rivalOf(id).out);
      e.node.className = `mark node ${node.kind} ${node.side}${dead && node.kind !== 'graft' ? ' dead' : ''}${e.node.classList.contains('new') ? ' new' : ''}`;
      e.node.style.setProperty('--c', color);
      e.node.style.setProperty('--dark', `color-mix(in oklab, ${color} 62%, #10151a)`);
      e.node.style.setProperty('--room', `${node.room}px`);
      e.node.style.setProperty('--push', `${node.push}px`);
      if (node.kind === 'graft') {
        const now = JSON.stringify(node.givers);
        if (e.for === now) return;
        e.for = now;
        const name = (g) => (g.id === 'you' ? 'your own idea' : `from ${bare(rivalOf(g.id).name)}`);
        e.node.replaceChildren(el('button', { type: 'button', 'aria-label': `The hybrid takes in parts: ${list(node.givers.map(name))}. Show the details.`, on: { click: showHybrid } },
          el('i', { cls: 'dot' }),
          el('span', { cls: 'words' }, node.givers.map((g) => el('span', { cls: `scion${g.out === g.parts ? ' left-out' : g.in + g.out < g.parts ? ' waiting' : ''}`, vars: { '--from': g.color || 'var(--accent)' } }, name(g), g.parts > 1 && el('small', {}, ` ${g.parts} parts`))))));
        return;
      }
      const recalled = (node.decisions || []).some((id) => decisionOf(id)?.memory);
      const key = node.label + node.question + recalled;
      if (e.for === key) return;
      e.for = key;
      const words = node.kind === 'silent' ? 'not logged' : node.label;
      const who = list(node.rivals.map((id) => bare(rivalOf(id).name)));
      e.node.replaceChildren(el('button', { type: 'button', 'aria-label': `${node.question} ${who}: ${words}.${recalled ? ' Learned from an earlier race.' : ''} Show the details.`, on: { click: () => (node.row ? showSplit(node.row) : showOwn(node)) } },
        el('i', { cls: 'dot' }),
        el('span', { cls: 'words' }, node.kind === 'own' || node.kind === 'shared' ? el('small', {}, node.question) : null, el('b', {}, recalled && el('span', { cls: 'recalled', title: 'Learned from an earlier race' }, sign('rings')), words))));
    }, (node.decisions || []).map((d) => `node:${d}`));
    place(entry, node.x, node.y);
    fresh.push(entry);
  }
  for (const level of scene.levels) {
    const entry = mark(`level:${level.question}`, (e) => {
      e.node.className = `mark level${e.node.classList.contains('new') ? ' new' : ''}`;
      e.node.replaceChildren(el('button', { type: 'button', on: { click: () => (level.row.graft ? showHybrid() : showSplit(level.row)) } }, level.question));
    });
    entry.node.style.setProperty('--room', `${level.room}px`);
    place(entry, level.x, scene.up ? level.y : 8);
    fresh.push(entry);
  }
  for (const strand of scene.strands) {
    const rival = rivalOf(strand.id);
    const tag = mark(`tip:${strand.id}`, (e) => {
      const [words, kind] = statusOf(rival, state);
      e.node.className = `mark tip ${kind}${scene.tight ? ' tight' : ''}${e.node.classList.contains('new') ? ' new' : ''}`;
      e.node.style.setProperty('--c', rival.color);
      e.node.style.setProperty('--dark', `color-mix(in oklab, ${rival.color} 62%, #10151a)`);
      const backed = state.bet?.rival === rival.id;
      const luck = backed && state.bet.outcome && !state.hush ? ` ${state.bet.outcome}` : '';
      const key = rival.name + words + state.hush + backed + luck;
      if (e.for === key) return;
      e.for = key;
      e.node.replaceChildren(el('button', { type: 'button', on: { click: () => showRival(rival.id) } }, el('span', { cls: 'badge' }, sign((rival.pick || rival.favourite) && !state.hush ? 'pick' : rival.id)), el('span', {}, el('b', {}, el('span', { cls: 'the' }, /^The /.test(rival.name) ? 'The ' : ''), rival.name.replace(/^The /, '')), el('small', {}, words)), backed && el('span', { cls: `acorn${luck}`, title: 'Your bet', role: 'img', 'aria-label': 'Your bet' }, sign('acorn'))));
    });
    place(tag, strand.tip.x, strand.tip.y);
    fresh.push(tag);
    for (const b of strand.breaks) {
      const p = strand.samples[Math.round(b.s * (strand.samples.length - 1))];
      const entry = mark(`break:${strand.id}:${b.name}`, (e) => {
        e.node.className = `mark break ${b.severity} ${strand.side}${e.node.classList.contains('new') ? ' new' : ''}`;
        e.node.replaceChildren(el('button', { type: 'button', 'aria-label': `The Saboteur got into ${bare(rival.name)}: ${b.title}. Show the details.`, title: b.title, on: { click: () => (rival.graft ? showHybrid() : showAttack(b.name)) } }, sign('crack')));
      });
      const push = b.nth * 27;
      place(entry, p.x + (scene.up ? (strand.side === 'left' ? push : -push) : push), p.y);
      fresh.push(entry);
    }
    for (const c of strand.closed || []) {
      const p = strand.samples[Math.round(c.s * (strand.samples.length - 1))];
      const entry = mark(`closed:${c.name}`, (e) => {
        e.node.className = `mark break closed ${strand.side}${e.node.classList.contains('new') ? ' new' : ''}`;
        e.node.replaceChildren(el('button', { type: 'button', 'aria-label': `Closed in the hybrid: ${c.title}. Show the details.`, title: `Closed: ${c.title}`, on: { click: () => showAttack(c.name) } }, sign('check')));
      });
      // On the other side of the branch than whatever still gets in.
      const push = c.nth * 27;
      place(entry, p.x + (scene.up ? (strand.side === 'left' ? push : -push) : push), p.y);
      fresh.push(entry);
    }
  }
  for (const [key, entry] of marks) {
    if (entry.used) continue;
    marks.delete(key);
    entry.node.classList.add('leaving');
    setTimeout(() => entry.node.remove(), still.matches ? 0 : 500);
  }
  requestAnimationFrame(() => fresh.forEach((e) => e.node.classList.remove('new')));
}

// ------------------------------------------------------------ drawing

function paintSky() {
  const sky = $('sky');
  const ratio = Math.min(2, devicePixelRatio || 1);
  sky.width = innerWidth * ratio;
  sky.height = innerHeight * ratio;
  const ctx = sky.getContext('2d');
  ctx.scale(ratio, ratio);
  const horizon = small.matches ? innerHeight * 0.86 : $('stage').getBoundingClientRect().bottom;
  LOOKS[look].ground(ctx, innerWidth, innerHeight, reading ? innerHeight * 0.86 : horizon);
}

function settle(now, dt) {
  const sinceVerdict = now - judgedAt;
  for (const rival of everyone()) {
    const a = (anim[rival.id] ||= { leaf: 0, out: 0, pick: 0, settled: 0 });
    const failed = rival.result && !rival.passed;
    const goal = {
      leaf: rival.passed ? 1 : 0,
      out: rival.out && !failed ? 1 : rival.out ? 0.75 : 0,
      pick: (rival.pick ? 1 : rival.favourite ? 0.55 : 0) * (sinceVerdict > 2700 ? 1 : 0),
      settled: state.judged ? 1 : 0,
    };
    for (const key of Object.keys(goal)) {
      if (still.matches || dt === null) a[key] = goal[key];
      else a[key] += (goal[key] - a[key]) * (1 - Math.exp(-dt * (key === 'leaf' ? 1.5 : 1.9)));
    }
  }
}

function draw(now) {
  if (!scene) return;
  const ctx = $('art').getContext('2d');
  const ratio = sharpness();
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, scene.W, scene.H);
  for (const strand of scene.strands) {
    const rival = rivalOf(strand.id);
    Object.assign(strand, anim[strand.id], { points: currentPoints(strand, now), busy: !rival.result && ['planning', 'building', 'testing'].includes(rival.stage) });
  }
  for (const node of scene.nodes) node.at = currentAt(node, now);
  const t = progress(now);
  const between = (a, b) => (a ? { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t } : b);
  scene.trunk = { root: between(before?.root, scene.root), crotch: between(before?.crotch, scene.crotch) };
  LOOKS[look].draw(ctx, { ...scene, ...scene.trunk }, still.matches ? 0 : now / 1000);
  if (now - struckAt < 1600) {
    for (const strand of scene.strands) for (const b of strand.breaks) drawStrike(ctx, LOOKS[look], scene, strand.points[Math.round(b.s * (strand.points.length - 1))], (now - struckAt) / 1000);
  }
}

let previous = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - previous) / 1000);
  if (document.hidden) return;
  // With reduced motion there is nothing to redraw between changes.
  if (still.matches && now - previous < 250) return;
  previous = now;
  // A replay waits for a bet, but not for ever.
  if (playing && replay && state.betting) {
    const left = Math.ceil((lastCall - now) / 1000);
    if (left <= 0) bet(null);
    else if ($('left')) $('left').textContent = left;
  } else if (playing && now >= nextAt && count < view.events.length) advance();
  if (reading) return;
  settle(now, dt);
  draw(now);
}

// ------------------------------------------------------------ moving through the race

function show(next, { quiet = false } = {}) {
  const was = state;
  const fresh = view.events.slice(count, next);
  count = next;
  state = stateAt(view, count);
  const now = performance.now();
  // First the evidence, then the recommendation.
  clearTimeout(hushing);
  if (state.judged && !was.judged) {
    judgedAt = quiet ? -1e9 : now;
    if (!quiet && !still.matches) {
      state.hush = true;
      hushing = setTimeout(() => {
        state = stateAt(view, count);
        dressed = '';
        arrange(0);
        dress();
      }, 2900);
    }
  }
  if (state.struck && !was.struck) struckAt = quiet ? -1e9 : now;
  if (!state.judged) judgedAt = -1e9;
  if (state.betting && !was.betting) {
    hand = null;
    lastCall = now + 45_000;
  }
  const duration = state.map && !was.map ? 2300 : 900;
  if (quiet) settle(now, null);
  arrange(quiet ? 0 : duration);
  dress();
  if (!quiet) for (const event of fresh) if (event.type === 'say') speak(event);
}
function advance() {
  show(count + 1);
  nextAt = performance.now() + (waits[count] ?? 0);
  if (count >= view.events.length && mode !== 'live') playing = false;
  if (count >= view.events.length) dress();
}
// Only in a replay. In a race of your own you bet in Claude Code.
function bet(rival, why = null) {
  view.events.splice(count, 0, { at: view.events[count - 1].at, type: 'bet', rival, why });
  waits = pace(view);
  hand = null;
  show(count + 1);
  playing = true;
  nextAt = performance.now() + 1700;
  dress();
}
function restart() {
  $('intro').hidden = true;
  if (replay) view.events = view.events.filter((e) => e.type !== 'bet');
  waits = pace(view);
  document.querySelectorAll('.bubble').forEach((b) => b.remove());
  shut();
  setReading(false);
  playing = true;
  show(1, { quiet: true });
  nextAt = performance.now() + 1400;
  dress();
}
function skip() {
  $('intro').hidden = true;
  document.querySelectorAll('.bubble').forEach((b) => b.remove());
  show(view.events.length, { quiet: true });
  playing = mode === 'live' && !gone;
  dress();
}
function reveal() {
  shut();
  setReading(false);
  const at = view.events.findIndex((e) => e.type === (view.verdict ? 'verdict' : 'map'));
  if (at < 0) return;
  playing = true;
  show(at, { quiet: true });
  nextAt = performance.now() + 900;
  dress();
}

function speak(event) {
  const time = Math.min(7500, 2600 + event.text.length * 34);
  const by = event.juror ? 'juror' : event.rival;
  const bubble = el('div', { cls: 'bubble', role: 'note' }, el('p', {}, event.text));
  const strand = scene?.strands.find((s) => s.id === by);
  if (small.matches && !reading) {
    // There's no room beside a name, so jokes appear at the edge of the screen.
    document.querySelectorAll('body > .bubble').forEach((b) => b.remove());
    const from = by === 'juror' ? 'A juror' : by === 'saboteur' ? 'The Saboteur' : rivalOf(by)?.name;
    bubble.append(el('small', {}, from));
    bubble.style.setProperty('--c', strand?.color || 'var(--quiet)');
    document.body.append(bubble);
  } else if (strand && !reading) {
    marks.get(`tip:${by}`)?.node.querySelector('.bubble')?.remove();
    const x = strand.tip.x;
    bubble.classList.add(x < 200 ? 'start' : x > scene.W - 200 ? 'end' : 'mid');
    bubble.style.setProperty('--c', strand.color);
    marks.get(`tip:${by}`).node.append(bubble);
  } else {
    const home = $(by === 'juror' ? 'jury' : 'saboteur');
    home.querySelector('.bubble')?.remove();
    home.append(bubble);
  }
  setTimeout(() => {
    bubble.classList.add('leaving');
    setTimeout(() => bubble.remove(), 500);
  }, time);
}

// ------------------------------------------------------------ the frame around the picture

// One line on how the hybrid did, below the headline.
function graftLine() {
  const { graft } = state;
  if (!graft.checked) return graft.parts.some((p) => p.did) ? `${graft.parts.filter((p) => p.did).length} of ${graft.parts.length} parts are in.` : 'It starts from its own version, and takes in what others did better.';
  const weak = graft.old.filter((a) => a.before === 'broke');
  const worse = graft.old.filter((a) => a.before === 'held' && a.after === 'broke').length;
  const closed = weak.length ? `${graft.closed.length} of ${weak.length} weak ${weak.length === 1 ? 'spot is' : 'spots are'} closed${worse ? `, but ${worse} old ${worse === 1 ? 'attack gets' : 'attacks get'} in now` : ''}.` : '';
  const margin = graft.judged && { clear: 'Neither juror thought it was close.', close: 'It was close.', 'only one left': 'The other one was ruled out.' }[graft.verdict.margin];
  return [closed, margin].filter(Boolean).join(' ');
}

const put = (node, ...children) => node.replaceChildren(...children.flat(3).filter(Boolean));
let dressed = '';
function dress() {
  $('task').textContent = headline(view.task);
  $('task').title = view.task;
  const line = nowLine(view, state);
  if ($('now').textContent !== line) $('now').textContent = line;
  const { recommended } = view.verdict || {};
  const duel = state.graft?.judged && state.chosen;
  const why = !state.judged || state.hush ? '' : state.latest === 'graft' ? graftLine() : duel
    ? state.graft.rival.judged && !state.graft.rival.pick && !state.graft.rival.lost ? 'The jurors couldn’t agree on the hybrid.' : `In the blind duel, the jury preferred ${state.graft.rival.pick ? 'the hybrid' : 'the original'}.`
    : state.chosen
    ? recommended ? (recommended.id === state.chosen.rival ? 'The jury recommended it too.' : `The jury recommended ${bare(rivalOf(recommended.id).name)}.`) : ''
    : recommended
    ? { clear: 'Both jurors agreed, and neither thought it was close.', close: view.verdict.jurors.length > 1 ? 'Both jurors picked it, but it was close.' : 'Only one juror gave a verdict.', 'only one left': 'It is the only one left standing.' }[recommended.margin]
    : view.verdict.split.length ? 'Each juror preferred a different one, so this is a real choice.' : 'Every version has a serious problem.';
  const tail = state.complete && !state.chosen && state.phase === 'mapped' && mode === 'live' ? 'Choose in Claude Code.' : '';
  if (state.judged || state.phase === 'mapped' || mode !== 'live') $('more').textContent = [why, luckLine(), makerLine(), tail].filter(Boolean).join(' ');
  else clock();

  const key = JSON.stringify([state.phase, state.attacks.map((a) => [a.name, a.title]), state.struck, state.judged, state.decided, playing, state.complete, state.says.length, gone, state.hush, state.betting, state.bet, view.record?.of, state.graft && [state.graft.checked, state.graft.struck, state.graft.judged]]);
  if (key !== dressed) {
    dressed = key;
    dressTable();
    dressSaboteur();
    dressJury();
    dressPlayer();
  }
  if (reading) tell();
  if (openPanel) openPanel();
}

// What your bet came to, in a few words.
const myRecord = () => {
  if (!replay) return view.record;
  // A replay knows one bet: the one just placed.
  const b = state.bet;
  if (!b?.outcome) return null;
  const tally = { won: b.outcome === 'won' ? 1 : 0, of: b.outcome === 'open' ? 0 : 1 };
  return { ...tally, streak: tally.won, best: tally.won, byReason: b.why ? { [b.why]: tally } : {}, byRival: { [b.rival]: tally }, bets: [{ task: view.task, name: rivalOf(b.rival).name, rival: b.rival, why: b.why, outcome: b.outcome }] };
};
function luckLine() {
  if (state.betting) return mode === 'live' ? 'Answer in Claude Code. Click a branch for the details.' : '';
  if (!state.judged || state.hush || !state.bet) return '';
  const { streak } = myRecord() || {};
  return { won: streak > 1 ? `You called it, ${streak} in a row.` : 'You called it.', lost: `You backed ${bare(rivalOf(state.bet.rival).name)}. Not this time.`, open: 'Your bet stays undecided.' }[state.bet.outcome];
}

// How the person who ran this race did, once you've placed your own bet.
function makerLine() {
  const { maker } = view;
  if (!replay || !maker || !state.judged || state.hush || !state.map) return '';
  const name = (id) => bare(rivalOf(id).name);
  const who = 'Whoever ran this race';
  // What they kept may give away how the hybrid did.
  const over = !view.graft || state.graft?.judged || (view.graft.quick && state.graft?.checked);
  const keeps = !over ? null : maker.kept === 'hybrid' ? 'the hybrid' : maker.kept ? `${name(maker.kept)}’s version` : null;
  if (maker.bet) {
    const too = state.bet?.rival === maker.bet ? ' too' : '';
    const kept = !maker.chose || !over ? '' : maker.kept === maker.bet ? ', and kept its version' : keeps ? `, but kept ${keeps}` : ', but kept none of them';
    return `${who} backed ${name(maker.bet)}${too}${kept}.`;
  }
  return keeps ? `${who} kept ${keeps}.` : '';
}

function dressTable() {
  const table = $('table');
  table.hidden = !state.betting;
  $('saboteur').hidden = state.betting;
  $('jury').hidden = state.betting;
  if (small.matches && state.betting && !hand) scrollTo({ top: 0 });
  if (!state.betting) return;
  const demo = replay;
  if (hand) {
    const reasons = Object.entries(view.reasons).map(([key, words]) => el('button', { type: 'button', cls: 'reason', on: { click: () => bet(hand, key) } }, words));
    put(table, el('h2', {}, sign('acorn'), `Why ${bare(rivalOf(hand).name)}?`, el('button', { type: 'button', cls: 'link', on: { click: () => { hand = null; dressTable(); } } }, 'Pick another')), el('div', { cls: 'cards' }, reasons));
    table.querySelector('.reason').focus({ preventScroll: true });
    return;
  }
  const cards = state.rivals.filter((r) => r.result?.outcome === 'built').map((r) => {
    const form = view.form?.[r.id];
    const facts = [statusOf(r, state)[0], `${r.result.added} lines`, form ? `picked by ${form.picked} of ${form.judged} juries here` : !demo && 'new to juries here'].filter(Boolean);
    return el('button', { type: 'button', cls: 'stake', vars: { '--c': r.color }, on: { click: () => { if (demo) { hand = r.id; dressTable(); } else showRival(r.id); } } }, el('span', { cls: 'badge' }, sign(r.id)), el('span', {}, el('b', {}, r.name), el('small', {}, facts.join(', '))));
  });
  const title = demo ? 'Put your acorn on one' : mode === 'live' ? 'Place your bet in Claude Code' : 'Place your bets';
  put(table, el('h2', {}, sign('acorn'), title, demo && el('button', { type: 'button', cls: 'link', on: { click: () => bet(null) } }, 'No bet, carry on'), demo && el('small', {}, 'Carries on by itself in ', el('span', { id: 'left' }, '45'), ' seconds')), el('div', { cls: 'cards' }, cards));
}

function dressSaboteur() {
  const home = $('saboteur');
  const bubble = home.querySelector('.bubble');
  const over = ['jury', 'judged', 'mapped'].includes(state.phase);
  if (!state.attacking && !state.struck) {
    home.classList.toggle('idle', !over);
    put(home, el('h2', {}, sign('saboteur'), 'The Saboteur'), el('p', {}, over ? 'Did not join this race.' : 'Not called yet.'));
    return;
  }
  home.classList.remove('idle');
  const chips = state.attacks.map((attack) => {
    const hits = state.rivals.filter((r) => r.breaks.some((b) => b.name === attack.name)).length;
    const result = !attack.results ? '' : hits ? `${attack.old ? 'Old trick, got' : 'Got'} into ${hits} of ${Object.keys(attack.results).length}` : attack.learned ? 'Old trick. They’ve learned' : attack.old ? 'Old trick. Nobody fell for it' : 'Nobody fell for it';
    const shut = state.graft?.closed.some((a) => a.name === attack.name);
    return el('button', { type: 'button', cls: `chip ${!attack.results ? 'waiting' : hits ? 'hit' : 'held'}`, on: { click: () => showAttack(attack.name) } }, el('b', {}, attack.title), result && el('small', {}, result, shut && ', closed in the hybrid'));
  });
  put(home, el('h2', {}, sign('saboteur'), 'The Saboteur'), chips.length ? el('div', { cls: 'chips' }, chips) : el('p', { cls: 'busy' }, 'Reading every version'), bubble);
}

function dressJury() {
  const home = $('jury');
  const bubble = home.querySelector('.bubble');
  const seats = [1, 2].map((seat) => {
    const juror = state.judged && !state.hush && view.verdict.jurors.find((j) => j.seat === seat);
    const first = juror && rivalOf(juror.ranking[0]);
    const words = first ? first.name : state.decided.includes(seat) ? 'Has decided' : state.jury && !state.judged ? 'Reading' : '';
    return el('button', { type: 'button', cls: `seat${words === 'Reading' ? ' busy' : ''}`, disabled: !juror, vars: { '--c': first ? first.color : 'var(--quiet)' }, on: { click: () => showJuror(seat) } }, el('span', { cls: 'badge' }, sign(first ? first.id : 'juror')), el('span', {}, el('b', {}, `Juror ${seat}`), words && el('small', {}, words)));
  });
  const none = state.judged && !view.verdict.jurors.length;
  home.classList.toggle('idle', !none && !state.jury && state.phase !== 'mapped');
  put(home, el('h2', {}, sign('juror'), 'The Jury'), none ? el('p', {}, 'Was not needed.') : state.jury ? el('div', { cls: 'seats' }, seats) : el('p', {}, state.phase === 'mapped' ? 'Did not sit for this race.' : 'Not called yet.'), bubble);
}

function dressPlayer() {
  const button = (name, words, run) => el('button', { type: 'button', on: { click: run } }, sign(name), words);
  const over = state.complete && (mode !== 'live' || state.map);
  const shown = [];
  if (state.graft) shown.push(button('hybrid', 'The hybrid', showHybrid));
  if (state.says.length) shown.push(button('says', `Overheard (${state.says.length})`, showSays));
  const record = myRecord();
  if (record?.bets.length && !state.hush && !state.betting) shown.push(button('acorn', record.streak > 1 ? `Your bets: ${record.streak} in a row` : 'Your bets', showRecord));
  if (!state.complete) {
    if (mode !== 'live' || gone) shown.push(playing ? button('pause', 'Pause', () => { playing = false; dress(); }) : button('play', 'Play', () => { playing = true; nextAt = performance.now(); dress(); }));
    shown.push(button('skip', mode === 'live' && !gone ? 'Catch up' : 'Skip to the end', skip));
  } else if (over) {
    if (state.map || state.judged) shown.push(button('again', 'Play the reveal again', reveal));
    shown.push(button('play', 'Watch the whole race', restart));
  }
  put($('player'), shown);
}

// ------------------------------------------------------------ the side panel

function open(title, icon, color, build) {
  const panel = $('panel');
  const refill = () => {
    const top = panel.scrollTop;
    put(panel, el('button', { type: 'button', id: 'shut', 'aria-label': 'Close', on: { click: shut } }, sign('close')), el('h2', { vars: { '--c': color || 'var(--accent)' } }, icon && el('span', { cls: 'badge' }, sign(icon)), title), build());
    panel.scrollTop = top;
  };
  const again = panel.hidden;
  openPanel = refill;
  panel.hidden = false;
  if (again) panel.returnTo = document.activeElement;
  refill();
  panel.scrollTop = 0;
  $('shut').focus({ preventScroll: true });
}
function shut() {
  const panel = $('panel');
  if (panel.hidden) return;
  panel.hidden = true;
  openPanel = null;
  if (panel.returnTo?.isConnected) panel.returnTo.focus({ preventScroll: true });
}
const who = (id) => {
  const r = rivalOf(id);
  return el('button', { type: 'button', cls: 'who', vars: { '--c': r.color }, on: { click: () => showRival(id) } }, el('span', { cls: 'badge' }, sign(id)), r.name);
};
const line = (label, text) => text && el('p', { cls: 'line' }, el('small', {}, label), text);
const attackLink = (name) => {
  const attack = state.attacks.find((a) => a.name === name);
  return attack && el('button', { type: 'button', cls: 'got-in', on: { click: () => showAttack(name) } }, sign('crack'), el('span', {}, el('small', {}, 'The Saboteur got in'), attack.title));
};
const decisionOf = (id) => state.rivals.flatMap((r) => r.decisions).find((d) => d.id === id);
// Where experience came in. A replay only knows that it did.
function recollection(d) {
  if (!d.memory) return null;
  const m = (view.memories?.[d.rival] || []).find((x) => x.key === d.memory);
  return el('div', { cls: 'recollection' }, sign('rings'), el('div', {}, el('small', {}, 'Learned from an earlier race'), m && el('b', {}, `${m.kind[0].toUpperCase()}${m.kind.slice(1)}`), m?.examples.map((e) => el('p', {}, `${e.title}${e.saw ? `: ${e.saw}` : ''}`))));
}
const decisionBody = (d) => [recollection(d), line('Why', d.why), line('Turned down', d.over), d.file && el('p', { cls: 'cite' }, d.file)];

function showOwn(node) {
  const d = decisionOf(node.decisions[0]);
  open(d.question, d.rival, rivalOf(d.rival).color, () => el('section', { cls: 'card', vars: { '--c': rivalOf(d.rival).color } }, who(d.rival), el('p', { cls: 'choice' }, d.choice), decisionBody(d)));
}
function showSplit(row) {
  open(row.question, null, null, () => [
    el('p', { cls: 'lede' }, row.result === 'agree' ? (state.rivals.every((r) => row.cells[r.id]) ? 'They all answered this the same way.' : 'Everyone who logged an answer said the same. The others said nothing.') : 'This is where they went different ways.'),
    state.rivals.map((r) => {
      const cell = row.cells[r.id];
      if (!cell) return el('section', { cls: 'card silent', vars: { '--c': r.color } }, who(r.id), el('p', {}, 'Did not log a decision about this.'));
      const d = decisionOf(cell.decision);
      return el('section', { cls: 'card', vars: { '--c': r.color } }, who(r.id), el('p', { cls: 'choice' }, cell.label), d && line('In its own words', d.choice), d && decisionBody(d), (cell.brokenBy || []).filter((n) => r.breaks.some((b) => b.name === n)).map(attackLink));
    }),
  ]);
}
const OUTCOME = { broke: 'Got in', held: 'Held', unproven: 'Not proven', 'not tried': 'Not tried' };
function showAttack(name) {
  const attack = () => state.attacks.find((a) => a.name === name);
  open(attack().title, 'saboteur', 'var(--danger)', () => {
    const a = attack();
    return [
      a.old && el('p', { cls: 'lede' }, a.kind ? `An old trick. It has worked in this project before: ${a.kind}.` : 'An old trick. It has worked in this project before.'),
      line('What should happen', a.expected),
      line('Why that matters', a.because),
      !a.results ? el('p', { cls: 'lede' }, 'Being written and tried. Nothing is proven until the race has run it twice on every version.') : state.rivals.map((r) => {
        const result = a.results[r.id];
        if (!result) return null;
        const ruling = state.judged && view.verdict.rulings.find((x) => x.attack === name && x.rival === r.id);
        const thrown = ruling?.ruling === 'dismissed';
        return el('section', { cls: `card ${result.outcome}`, vars: { '--c': r.color } }, who(r.id), el('p', { cls: 'choice' }, thrown ? 'Got in, but the jury threw it out' : OUTCOME[result.outcome], result.outcome === 'broke' && !thrown ? ` (${ruling?.ruling || a.severity})` : ''), line('What happened', result.saw), ruling && line(ruling.agreed ? 'The jury' : 'The jury, though the jurors disagreed', ruling.why));
      }),
      state.graft?.checked && state.graft.old.filter((o) => o.name === name).map((o) => el('section', { cls: `card ${o.after}`, vars: { '--c': rivalOf('hybrid').color } }, who('hybrid'), el('p', { cls: 'choice' }, o.before === 'broke' && o.after === 'held' ? 'Closed' : OUTCOME[o.after]), line('What happened', o.saw))),
      a.results && el('p', { cls: 'lede' }, `The race ran each script twice, ${view.sabotage.box ? 'in a locked box with no internet' : 'without a locked box'}.${state.judged && view.verdict.rulings.length ? '' : ' How serious it is, is only the Saboteur’s opinion so far.'}`),
    ];
  });
}
const citation = (cite) => {
  const attack = cite.startsWith('attack:') && state.attacks.find((a) => a.name === cite.slice(7));
  return attack ? `Attack: ${attack.title}` : cite === 'tests' ? 'Test results' : cite;
};
const pointList = (points) => points.length > 0 && el('ul', { cls: 'points' }, points.map((p) => el('li', { cls: p.side }, el('span', {}, p.point), el('small', { cls: 'cite' }, citation(p.cite), p.both ? ', both jurors' : ''))));
function showJuror(seat) {
  const juror = view.verdict.jurors.find((j) => j.seat === seat);
  open(`Juror ${seat}`, 'juror', null, () => [
    el('p', { cls: 'choice' }, `“${juror.why}”`),
    el('p', { cls: 'lede' }, juror.margin === 'clear' ? 'Did not think it was close.' : 'Thought it was close.', ' Judged without knowing who wrote what.'),
    juror.ranking.map((id, i) => el('section', { cls: 'card', vars: { '--c': rivalOf(id).color } }, el('p', { cls: 'rank' }, `${i + 1}`), who(id), pointList(juror.points.filter((p) => p.rival === id)))),
  ]);
}
const FATE = { taken: 'Taken', adapted: 'Solved in its own way', 'left out': 'Left out' };
function hybridBody() {
  const { graft } = state;
  const original = rivalOf(graft.base);
  const { rival } = graft;
  const result = graft.checked && graft.result;
  const old = (title, test, tone) => {
    const found = graft.checked ? graft.old.filter(test) : [];
    return found.length > 0 && [el('p', { cls: `verdict ${tone}` }, title), el('ul', { cls: 'plain' }, found.map((a) => el('li', {}, el('button', { type: 'button', cls: 'link', on: { click: () => showAttack(a.name) } }, a.title), a.saw && el('small', {}, ` ${a.saw}`))))];
  };
  const holding = graft.checked ? graft.old.filter((a) => a.before === 'held' && a.after === 'held').length : 0;
  return [
    el('p', { cls: 'choice' }, `It grew from ${bare(original.name)}’s version, and ${bare(original.name)} built it.`),
    rival.out && el('p', { cls: 'verdict out' }, `Ruled out: ${rival.out}.`),
    graft.judged && el('p', { cls: `verdict${rival.pick ? '' : ' out'}` }, rival.pick ? 'It beat the original in a blind duel.' : rival.lost ? 'It lost the blind duel. The original is still the better one.' : 'The jurors couldn’t agree which of the two is better.'),
    graft.quick && graft.checked && el('p', { cls: 'verdict out' }, 'A quick hybrid. It has faced the old attacks and the tests, but nobody has judged whether the mix is good code.'),
    result && el('p', { cls: 'lede' }, `${{ passed: 'Tests pass', failed: 'Tests fail', timeout: 'The tests did not finish', none: 'No tests' }[result.tests]}. Compared with the original: ${result.added} lines added, ${result.removed} removed${result.tokens ? `, for ${result.tokens.toLocaleString('en-US')} new tokens` : ''}.`),
    el('h3', {}, 'What it took in'),
    graft.parts.map((p) => el('section', { cls: 'card', vars: { '--c': p.color || 'var(--accent)' } }, p.from ? who(p.from) : el('b', {}, 'Your own idea'), el('p', { cls: 'choice' }, p.text), p.did ? line(FATE[p.did], p.how) : el('p', {}, 'Not in yet.'), p.file && el('p', { cls: 'cite' }, p.file))),
    graft.checked && graft.old.length > 0 && el('h3', {}, 'The old attacks, run again'),
    old('Closed', (a) => a.before === 'broke' && a.after === 'held', ''),
    old('Still gets in', (a) => a.before === 'broke' && a.after === 'broke', 'out'),
    old('Gets in now, though the original held', (a) => a.before === 'held' && a.after === 'broke', 'out'),
    old('Could not be checked', (a) => a.after === 'unproven', 'out'),
    holding > 0 && el('p', {}, `Still holding against ${holding} more.`),
    graft.struck && graft.attacks.length > 0 && [el('h3', {}, 'The duel: new attacks on both'), graft.attacks.map((a) => el('section', { cls: 'card' }, el('p', { cls: 'choice' }, a.title), line('What should happen', a.expected), ['hybrid', graft.base].map((id) => {
      const r = a.results[id];
      const ruling = graft.judged && graft.verdict.rulings.find((x) => x.attack === a.name && x.rival === id);
      return r && line(id === 'hybrid' ? 'The hybrid' : 'The original', `${OUTCOME[r.outcome]}${ruling ? ` (${ruling.ruling})` : ''}${r.saw ? `: ${r.saw}` : ''}`);
    })))],
    graft.judged && graft.verdict.jurors.length > 0 && [el('h3', {}, 'The jurors, who weren’t told which is which'), graft.verdict.jurors.map((j) => el('section', { cls: 'card' }, el('b', {}, `Juror ${j.seat} preferred ${j.ranking[0] === 'hybrid' ? 'the hybrid' : 'the original'}`), el('p', {}, j.why)))],
    rival.says.length > 0 && [el('h3', {}, 'Overheard while building'), rival.says.map((s) => el('blockquote', { vars: { '--c': original.color } }, s.text, el('cite', {}, original.name)))],
    result?.branch && el('p', { cls: 'cite' }, `Branch: ${result.branch}`),
  ];
}
function showHybrid() {
  open('The Hybrid', 'hybrid', rivalOf('hybrid').color, hybridBody);
}
const ORIGINALS = { passed: 'It edited existing tests. The original versions still pass.', failed: 'It edited existing tests, and the original versions fail on its code.', timeout: 'It edited existing tests. The originals did not finish.', none: '' };
function showRival(id) {
  if (id === 'hybrid') return showHybrid();
  open(rivalOf(id).name, id, rivalOf(id).color, () => {
    const r = rivalOf(id);
    const { result } = r;
    return [
      el('p', { cls: 'choice' }, `“${r.belief}”`),
      r.out && el('p', { cls: 'verdict out' }, `Ruled out: ${r.out}.`),
      r.pick && !state.hush && el('p', { cls: 'verdict' }, 'Recommended by the jury.'),
      result && el('p', { cls: 'lede' }, `${statusOf({ ...r, out: null, pick: false, favourite: false, chosen: false }, state)[0]}. ${result.files} ${result.files === 1 ? 'file' : 'files'}, ${result.added} lines added, ${result.removed} removed${result.tokens ? `, ${result.tokens.toLocaleString('en-US')} new tokens` : ''}. ${result.changedTests?.length ? ORIGINALS[result.originalTests] || '' : ''}`),
      state.judged && pointList(view.verdict.points[id] || []),
      r.breaks.map((b) => attackLink(b.name)),
      (view.memories?.[id] || []).length > 0 && [el('h3', {}, 'What they remember'), view.memories[id].map((m) => el('section', { cls: 'card memory', vars: { '--c': r.color } },
        el('b', {}, `${m.kind[0].toUpperCase()}${m.kind.slice(1)}`),
        el('p', {}, m.shared ? 'A trap that has caught several of them.' : `Broken by it ${m.broken === 1 ? 'once' : `${m.broken} times`}. ${m.heldSince >= 3 ? 'Has learned: it held every time since.' : m.heldSince ? `Has held ${m.heldSince === 1 ? 'once' : 'twice'} since.` : 'Hasn’t held against it since.'}`),
        m.examples.map((e) => el('p', { cls: 'was' }, `${e.title}${e.saw ? `: ${e.saw}` : ''}`))))],
      el('h3', {}, 'Decisions'),
      r.decisions.length ? r.decisions.map((d) => el('section', { cls: 'card', vars: { '--c': r.color } }, el('small', {}, d.question), el('p', { cls: 'choice' }, d.choice), decisionBody(d))) : el('p', {}, 'None logged yet.'),
      r.says.length > 0 && [el('h3', {}, 'Overheard'), r.says.map((s) => el('blockquote', {}, s.text))],
      result?.branch && el('p', { cls: 'cite' }, `Branch: ${result.branch}`),
    ];
  });
}
const speaker = (s) => (s.juror ? 'A juror' : s.rival === 'saboteur' ? 'The Saboteur' : s.rival === 'hybrid' ? `${rivalOf(state.graft.base).name}, building the hybrid` : rivalOf(s.rival)?.name || '');
function lettersLine() {
  const letters = Object.entries(view.sabotage?.letters || {}).filter(([, id]) => rivalOf(id));
  return state.struck && letters.length > 0 && el('p', { cls: 'lede' }, `To the Saboteur, ${list(letters.map(([letter, id]) => `${letter} was ${bare(rivalOf(id).name)}`))}.`);
}
function showSays() {
  open('Overheard', 'says', null, () => [state.says.map((s) => el('blockquote', { vars: { '--c': rivalOf(s.rival)?.color || 'var(--quiet)' } }, s.text, el('cite', {}, speaker(s)))), lettersLine()]);
}

const RESULTS = { won: 'You called it', lost: 'Not this time', open: 'Undecided' };
function showRecord() {
  open('Your bets', 'acorn', null, () => {
    const record = myRecord();
    if (!record) return el('p', {}, 'No bets have been settled yet.');
    const pips = (t) => {
      const shown = Math.min(t.of, 12);
      return el('span', { cls: 'pips', 'aria-hidden': 'true' }, Array.from({ length: shown }, (_, i) => el('i', { cls: i < Math.round((t.won / t.of) * shown) ? 'on' : 'off' })));
    };
    const rows = (group, label) => Object.entries(group).filter(([, t]) => t.of).sort((a, b) => b[1].won / b[1].of - a[1].won / a[1].of || b[1].of - a[1].of).map(([key, t]) => el('li', {}, el('span', {}, label(key)), pips(t), el('b', {}, `${t.won} of ${t.of}`)));
    const reasons = rows(record.byReason, (key) => view.reasons[key]);
    const rivals = rows(record.byRival, (key) => record.bets.find((b) => b.rival === key)?.name || key);
    return [
      el('p', { cls: 'choice' }, record.of ? `You called ${record.won} of ${record.of}.` : 'Nothing has been decided yet.', record.streak > 1 ? ` ${record.streak} in a row right now.` : '', record.best > Math.max(1, record.streak) ? ` Your best run is ${record.best}.` : ''),
      // A few bets prove nothing, so don't pretend that they do.
      record.of > 0 && record.of < 5 && el('p', { cls: 'lede' }, 'It takes more bets than this to say anything about your judgement.'),
      reasons.length > 0 && [el('h3', {}, 'When you trusted this reason'), el('ul', { cls: 'tally' }, reasons)],
      rivals.length > 0 && [el('h3', {}, 'When you backed'), el('ul', { cls: 'tally' }, rivals)],
      el('h3', {}, 'Your bets'),
      [...record.bets].reverse().slice(0, 12).map((b) => el('section', { cls: `card bet ${b.outcome}`, vars: { '--c': 'var(--accent)' } }, el('small', {}, b.task), el('p', { cls: 'choice' }, `${b.name}. ${RESULTS[b.outcome]}.`), b.why && el('p', {}, view.reasons[b.why]))),
      replay && el('p', { cls: 'lede' }, 'In your own project, this fills up with every race you bet on.'),
    ];
  });
}

// ------------------------------------------------------------ the same race as text

function tell() {
  const rows = (state.map || []);
  put($('story'),
    // The title is only the first line, and nothing may be hidden from a reader.
    view.task.trim() !== headline(view.task) && [el('h2', {}, 'The whole task'), el('p', { cls: 'whole' }, view.task.trim())],
    el('h2', {}, 'The versions'),
    el('ul', { cls: 'plain' }, state.rivals.map((r) => el('li', { vars: { '--c': r.color } }, who(r.id), ` ${statusOf(r, state)[0]}. `, r.out ? `${r.out[0].toUpperCase()}${r.out.slice(1)}. ` : '', `Believes: ${r.belief}`))),
    rows.length > 0 && [el('h2', {}, 'Where they split'), el('div', { cls: 'scroll' }, el('table', {},
      el('thead', {}, el('tr', {}, el('th', {}, 'Decision'), state.rivals.map((r) => el('th', { scope: 'col' }, r.name)))),
      el('tbody', {}, rows.map((row) => el('tr', {}, el('th', { scope: 'row' }, el('button', { type: 'button', cls: 'link', on: { click: () => showSplit(row) } }, row.question), row.result === 'agree' && el('small', {}, state.rivals.every((r) => row.cells[r.id]) ? 'They agreed' : 'Those who answered agreed')), state.rivals.map((r) => {
        const cell = row.cells[r.id];
        const got = (cell?.brokenBy || []).filter((n) => r.breaks.some((b) => b.name === n));
        return el('td', {}, cell ? cell.label : el('i', {}, 'not logged'), got.length > 0 && el('small', { cls: 'hit' }, `Saboteur got in: ${list(got.map((n) => state.attacks.find((a) => a.name === n).title))}`));
      }))))))],
    !rows.length && [el('h2', {}, 'Decisions so far'), state.rivals.map((r) => [el('h3', {}, r.name), r.decisions.length ? el('ul', {}, r.decisions.map((d) => el('li', {}, `${d.question} ${d.choice}`))) : el('p', {}, 'None logged yet.')])],
    state.attacks.length > 0 && [el('h2', {}, 'The Saboteur’s attacks'), el('ul', {}, state.attacks.map((a) => el('li', {}, el('button', { type: 'button', cls: 'link', on: { click: () => showAttack(a.name) } }, a.title), ': ', !a.results ? 'being tried' : list(state.rivals.filter((r) => a.results[r.id]).map((r) => `${bare(r.name)} ${r.breaks.some((b) => b.name === a.name) ? 'was broken' : a.results[r.id].outcome === 'unproven' ? 'not proven' : 'held'}`)))))],
    state.judged && view.verdict.jurors.length > 0 && [el('h2', {}, 'The jury'), el('p', {}, nowLine(view, { ...state, chosen: null, latest: null })), view.verdict.jurors.map((j) => [el('h3', {}, `Juror ${j.seat}: ${list(j.ranking.map((id) => rivalOf(id).name))}`), el('p', {}, `“${j.why}”`)])],
    state.graft && [el('h2', {}, 'The hybrid'), hybridBody()],
    state.bet && [el('h2', {}, 'Your bet'), el('p', {}, `${rivalOf(state.bet.rival).name}${state.bet.why ? `, because: ${view.reasons[state.bet.why]}` : ''}. ${state.bet.outcome && !state.hush ? `${RESULTS[state.bet.outcome]}.` : ''}`)],
    state.says.length > 0 && [el('h2', {}, 'Overheard'), state.says.map((s) => el('blockquote', {}, s.text, el('cite', {}, speaker(s)))), lettersLine()]);
}
function setReading(on) {
  if (reading === on) return;
  reading = on;
  document.documentElement.toggleAttribute('data-reading', on);
  $('story').hidden = !on;
  $('stage').hidden = on;
  $('reading').setAttribute('aria-pressed', on);
  $('reading').textContent = on ? 'Back to the picture' : 'Read as text';
  if (on) tell();
  else {
    settle(performance.now(), null);
    arrange(0);
  }
  paintSky();
}

// Quiet stretches are normal, so say how long this one has lasted.
function clock() {
  if (mode !== 'live' || gone || state.judged || state.phase === 'mapped') return;
  if (state.betting) {
    $('more').textContent = luckLine();
    return;
  }
  const quiet = Math.round((Date.now() - view.startedAt - state.since) / 1000);
  const words = quiet < 8 ? '' : `Last news ${quiet < 60 ? `${quiet} seconds` : `${Math.floor(quiet / 60)} min ${quiet % 60} s`} ago.`;
  if ($('more').textContent !== words) $('more').textContent = words;
}
setInterval(clock, 1000);

// ------------------------------------------------------------ staying up to date

async function refresh() {
  if (mode !== 'live') return;
  try {
    const reply = await fetch('state', { cache: 'no-store' });
    if (!reply.ok) throw new Error('closed');
    const next = await reply.json();
    const more = next.events.length > view.events.length;
    view = next;
    waits = pace(view).map((w, i) => (view.events[i].type === 'map' && view.verdict ? 5200 : Math.min(w, 420)));
    if (more && state.complete) {
      playing = true;
      nextAt = performance.now() + 120;
    }
    if (!state.hush) state = stateAt(view, count);
    dress();
    setTimeout(refresh, state.chosen ? 10_000 : 1000);
  } catch {
    // Claude Code has closed the race. What is on screen stays usable.
    gone = true;
    dressed = '';
    dress();
  }
}

for (const [name, words] of Object.entries(LOOK_NAMES)) {
  $('looks').append(el('label', { cls: `pick-${name}` }, el('input', { type: 'radio', name: 'look', value: name, on: { change: () => setLook(name) } }), el('span', {}, words)));
}
$('reading').addEventListener('click', () => setReading(!reading));
addEventListener('keydown', (e) => {
  if (e.key === 'Escape') shut();
});
let resizing;
new ResizeObserver(() => {
  clearTimeout(resizing);
  resizing = setTimeout(() => {
    paintSky();
    arrange(Math.max(0, moved.at + moved.for - performance.now()));
  }, 60);
}).observe($('stage'));
addEventListener('resize', paintSky);

// ------------------------------------------------------------ a replay's opening, and its preview

const NUMBERS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight'];
function welcome() {
  const n = view.rivals.length;
  put($('intro'),
    el('p', { cls: 'choice' }, `${NUMBERS[n] || n} AI developers with different beliefs built the same feature. `, view.verdict ? 'Watch, then guess who the jury picks.' : 'Watch where they went different ways.'),
    el('ul', { cls: 'cast' }, view.rivals.map((r) => el('li', { vars: { '--c': r.color } }, el('span', { cls: 'badge' }, sign(r.id)), el('span', {}, el('b', {}, r.name), el('small', {}, r.belief))))),
    el('button', { type: 'button', id: 'watch', on: { click: restart } }, sign('play'), 'Watch the race'));
  $('intro').hidden = false;
  $('watch').focus({ preventScroll: true });
}

function save(blob, name) {
  const link = el('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}
async function savePoster(result) {
  const at = view.events.findIndex((e) => e.type === 'bets');
  const shown = stateAt({ ...view, events: view.events.filter((e) => e.type !== 'bet') }, result ? view.events.length : at + 1);
  const canvas = await drawPoster(view, shown, look);
  canvas.toBlob((blob) => save(blob, `${review.name}${result ? '' : '-no-spoilers'}.png`), 'image/png');
}
// What was taken out, what to look at, and what sharing would give away.
function showReview() {
  const { removed, check, weaknesses } = review;
  const many = (n, word) => `${n} ${word}${n === 1 ? '' : /s$/.test(word) ? 'es' : 's'}`;
  put($('review'),
    el('h2', {}, 'Before you share this'),
    el('p', {}, 'Only you can see this list. Nothing has been sent anywhere.'),
    weaknesses.titles.length > 0 && el('section', { cls: 'warning' },
      el('h3', {}, sign('crack'), 'This shows how to break your code'),
      el('p', {}, `${weaknesses.kept ? 'You kept' : 'The jury picked'} ${bare(weaknesses.rival)}’s version, and the Saboteur got into it. Anyone who sees this replay learns how. If that code is in use, fix it first or don’t share.`),
      el('ul', {}, weaknesses.titles.map((t) => el('li', {}, t)))),
    check.length > 0 && el('section', {},
      el('h3', {}, 'Please check'),
      el('p', {}, 'These are still in there. No filter can know whether they’re private to you.'),
      el('ul', { cls: 'checks' }, check.slice(0, 40).map((c) => el('li', {}, el('details', {}, el('summary', {}, el('b', {}, c.word), el('small', {}, c.kind, c.times > 1 ? `, ${c.times} times` : '')), el('p', {}, c.sentence))))),
      check.length > 40 && el('p', {}, `And ${check.length - 40} more. “Read as text” shows everything.`),
      el('p', {}, 'To black something out, tell Claude the word.')),
    el('section', {},
      el('h3', {}, 'Taken out'),
      el('ul', {}, Object.entries(removed).map(([kind, n]) => el('li', {}, many(n, kind)))),
      el('p', {}, 'Your code, dates, and other races were never in it.')),
    el('div', { cls: 'saves' },
      el('a', { href: 'replay', download: `${review.name}.html` }, 'Save the replay'),
      el('button', { type: 'button', on: { click: () => savePoster(true) } }, 'Save the poster'),
      view.verdict && el('button', { type: 'button', on: { click: () => savePoster(false) } }, 'Save a poster without the result'),
      el('small', {}, `Posters use the look you’ve chosen: ${LOOK_NAMES[look]}.`)));
}
if (replay) {
  put($('brand'), el('a', { href: 'https://github.com/ManavShar/best-of-tree', target: '_blank', rel: 'noopener noreferrer' }, 'Made with Best of Tree'));
}
if (review) document.documentElement.dataset.review = '';

settle(0, null);
setLook(savedLook() || 'tree', false);
dress();
document.fonts?.ready.then(() => arrange(0));
if (replay) welcome();
requestAnimationFrame(frame);
setTimeout(refresh, 1000);
