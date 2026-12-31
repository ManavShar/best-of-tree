// What the page knows at each moment, and where everything goes. No drawing and
// no page elements in here, so it can be tested on its own.

// Details and clarifications come after the first line of a task.
export const headline = (task) => task.trim().split('\n')[0].trim();
export const bare = (name) => name.replace(/^The /, 'the ');
export const list = (words) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`);

// A split jury, or one that recommends nobody, leaves a bet undecided, unless
// your version was ruled out or neither juror wanted it.
export function outcomeOf(verdict, rivalId) {
  if (verdict.recommended) return verdict.recommended.id === rivalId ? 'won' : 'lost';
  if (verdict.ruledOut.some((r) => r.id === rivalId)) return 'lost';
  return verdict.split.length && !verdict.split.includes(rivalId) ? 'lost' : 'open';
}

// The hybrid after the events seen so far. It is drawn like one more rival, but
// it isn't one: it has no part in the race, the bets or the first verdict.
function graftAt(view, seen, choice) {
  // An attack that the first jury threw out was never a weak spot.
  const graft = view.graft && { ...view.graft, old: view.graft.old.filter((a) => !(a.thrownOut && a.before === 'broke')) };
  const has = (type) => seen.some((e) => e.type === type);
  if (!graft || !has('graft')) return null;
  const base = view.rivals.find((r) => r.id === graft.base);
  const checked = has('graft-checked') && Boolean(graft.result);
  const struck = has('graft-struck');
  const judged = has('graft-verdict') && Boolean(graft.verdict);
  const called = (who) => seen.some((e) => e.type === 'graft-called' && e.who === who);
  const parts = graft.parts.map((p) => {
    const note = seen.filter((e) => e.type === 'graft-part' && e.part === p.number).at(-1);
    return { ...p, did: note?.did ?? null, how: note?.how, file: note?.file, color: view.rivals.find((r) => r.id === p.from)?.color };
  });
  const thrown = (a) => judged && graft.verdict.rulings.some((r) => r.attack === a.name && r.rival === 'hybrid' && r.ruling === 'dismissed');
  const open = checked ? graft.old.filter((a) => a.after === 'broke') : [];
  const fresh = struck ? graft.attacks.filter((a) => a.results.hybrid?.outcome === 'broke' && !thrown(a)) : [];
  const winner = judged ? graft.verdict.winner : null;
  const passed = checked && graft.result.tests !== 'failed' && graft.result.tests !== 'timeout';
  return {
    ...graft,
    parts,
    checked,
    struck,
    judged,
    attacking: called('saboteur') && !struck,
    comparing: called('jury') && !judged,
    closed: checked ? graft.old.filter((a) => a.before === 'broke' && a.after === 'held') : [],
    rival: {
      id: 'hybrid',
      name: 'The Hybrid',
      belief: base.belief,
      color: base.color,
      graft: true,
      quick: graft.quick,
      stage: seen.filter((e) => e.type === 'graft-stage').at(-1)?.stage || 'building',
      decisions: [],
      says: seen.filter((e) => e.type === 'say' && e.rival === 'hybrid'),
      result: checked ? graft.result : null,
      passed,
      breaks: [...open, ...fresh].map((a) => ({ name: a.name, title: a.title, severity: (judged && graft.verdict.rulings.find((r) => r.attack === a.name && r.rival === 'hybrid')?.ruling) || a.severity || 'minor' })),
      out: judged ? graft.verdict.ruledOut.find((r) => r.id === 'hybrid')?.reason || null : null,
      pick: winner === 'hybrid',
      lost: judged && winner === graft.base,
      judged,
      favourite: false,
      chosen: choice?.rival === 'hybrid',
    },
  };
}

// The race after its first `count` events.
export function stateAt(view, count) {
  const seen = view.events.slice(0, count);
  const has = (type) => seen.some((e) => e.type === type);
  const called = (who) => seen.some((e) => e.type === 'called' && e.who === who);
  const finished = has('finish') && Boolean(view.results);
  const struck = has('sabotage') && Boolean(view.sabotage);
  const judged = has('verdict') && Boolean(view.verdict);
  const mapped = has('map') && Boolean(view.map);
  const attacking = called('saboteur') || seen.some((e) => e.rival === 'saboteur' || e.type === 'attack');

  // Somebody may choose, grow a hybrid after all, and choose again.
  const lastChoice = seen.filter((e) => e.type === 'choice').at(-1);
  const choice = lastChoice && view.choice ? { ...view.choice, rival: lastChoice.rival === undefined ? view.choice.rival : lastChoice.rival } : null;
  const graft = graftAt(view, seen, choice);

  const rivals = view.rivals.map((rival) => {
    const mine = seen.filter((e) => e.rival === rival.id);
    const result = finished ? view.results[rival.id] : null;
    const breaks = !struck ? [] : view.sabotage.attacks.filter((a) => a.results[rival.id]?.outcome === 'broke').map((a) => {
      const ruling = judged ? view.verdict.rulings.find((r) => r.attack === a.name && r.rival === rival.id) : null;
      return { name: a.name, title: a.title, severity: ruling?.ruling || a.severity };
    }).filter((b) => b.severity !== 'dismissed');
    return {
      ...rival,
      stage: mine.filter((e) => e.type === 'stage').at(-1)?.stage || 'waiting',
      decisions: mine.filter((e) => e.type === 'decision'),
      says: mine.filter((e) => e.type === 'say'),
      result,
      passed: result ? (result.tests === 'none' ? result.outcome === 'built' : result.tests === 'passed') : false,
      breaks,
      out: judged ? view.verdict.ruledOut.find((r) => r.id === rival.id)?.reason || null : null,
      pick: judged && view.verdict.recommended?.id === rival.id,
      favourite: judged && view.verdict.split.includes(rival.id),
      chosen: choice?.rival === rival.id,
      beaten: Boolean(graft?.rival.pick) && graft.base === rival.id,
    };
  });

  // Later notes on an attack replace earlier ones.
  const attacks = new Map();
  for (const e of seen) if (e.type === 'attack') attacks.set(e.name, { ...e, results: null });
  if (struck) for (const a of view.sabotage.attacks) attacks.set(a.name, a);

  const bet = seen.find((e) => e.type === 'bet');

  let phase = 'race';
  if (finished) phase = 'collected';
  if (finished && attacking) phase = struck ? 'collected' : 'sabotage';
  if (called('jury')) phase = 'jury';
  if (judged) phase = 'judged';
  if (mapped) phase = 'mapped';

  return {
    phase,
    rivals,
    attacks: [...attacks.values()],
    struck,
    judged,
    attacking,
    jury: called('jury') || judged,
    decided: seen.filter((e) => e.type === 'decided').map((e) => e.juror),
    map: mapped ? view.map : null,
    says: seen.filter((e) => e.type === 'say'),
    betting: has('bets') && !bet && !struck && !judged,
    bet: bet?.rival ? { rival: bet.rival, why: bet.why, outcome: judged ? outcomeOf(view.verdict, bet.rival) : null } : null,
    chosen: choice,
    graft,
    // What the latest news is about: the choice, or a hybrid that came after it.
    latest: seen.filter((e) => e.type === 'choice' || e.type.startsWith('graft')).at(-1)?.type === 'choice' ? 'choice' : graft ? 'graft' : null,
    since: seen.filter((e) => e.type !== 'say').at(-1)?.at ?? 0,
    complete: count >= view.events.length,
  };
}

// A few words on how a rival is doing, and what kind of news that is.
export function statusOf(rival, state) {
  if (rival.chosen) return ['Your choice', 'pick'];
  if (rival.graft) {
    if (rival.out) return ['Ruled out', 'out'];
    if (rival.pick) return ['Won the duel', 'pick'];
    if (rival.lost) return ['Lost the duel', 'alive'];
    if (rival.judged) return ['The jury is split', 'alive'];
    if (rival.result && !rival.passed) return ['Tests fail', 'out'];
    if (rival.result) return [rival.quick ? 'Not judged' : 'Facing the original', 'alive'];
    return ['Being built', ''];
  }
  if (rival.beaten) return ['Beaten by the hybrid', 'alive'];
  if (rival.out) return ['Ruled out', 'out'];
  if (state.hush && (rival.pick || rival.favourite)) return ['Still standing', 'alive'];
  if (rival.pick) return ['The jury’s pick', 'pick'];
  if (rival.favourite) return ['One juror’s pick', 'pick'];
  if (rival.result) {
    if (rival.result.outcome !== 'built') return ['Built nothing', 'out'];
    if (rival.passed) return [rival.result.tests === 'none' ? 'Finished' : 'Tests pass', 'alive'];
    return ['Tests fail', 'out'];
  }
  return { waiting: ['Reading the project', ''], planning: ['Planning', ''], building: ['Building', ''], testing: ['Testing', ''], done: ['Done', ''], stuck: ['Stuck', 'out'] }[rival.stage] || ['', ''];
}

// One honest sentence about what is going on right now.
export function nowLine(view, state) {
  if (state.hush) {
    const out = state.rivals.filter((r) => r.out);
    return out.length ? `First, the evidence. ${list(out.map((r) => bare(r.name))).replace(/^t/, 'T')} ${out.length > 1 ? 'are' : 'is'} ruled out.` : 'First, the evidence. Nobody is ruled out.';
  }
  if (state.betting) return 'Who will the jury pick?';
  const names = (list_) => list(list_.map((r) => bare(r.name)));
  const start = (text) => text.replace(/^t/, 'T');
  if (state.latest === 'graft') {
    const { graft } = state;
    if (graft.judged) return graft.rival.pick ? 'The hybrid beat the original.' : graft.rival.lost ? 'The hybrid lost. The original is still the better one.' : 'The jurors can’t agree on the hybrid.';
    if (graft.comparing) return 'Two jurors are comparing the hybrid with the original, without knowing which is which.';
    if (graft.attacking) return 'The Saboteur is attacking the hybrid and the original, without knowing which is which.';
    if (graft.struck) return 'The new attacks have been run on both. Next, the verdict.';
    if (graft.checked) return graft.quick ? 'The hybrid is ready. Nobody has judged it.' : 'The hybrid has faced the old attacks. Next, the duel.';
    return `${start(bare(view.rivals.find((r) => r.id === graft.base).name))} is building a hybrid.`;
  }
  if (state.chosen) return state.chosen.rival === 'hybrid' ? 'You chose the hybrid.' : state.chosen.rival ? `You chose ${bare(view.rivals.find((r) => r.id === state.chosen.rival).name)}.` : 'You chose none of them.';
  if (state.phase === 'mapped' || state.phase === 'judged') {
    if (!view.verdict || !state.judged) return 'The race is over. This is where they split.';
    const { recommended, split } = view.verdict;
    if (recommended) return `The jury recommends ${bare(view.rivals.find((r) => r.id === recommended.id).name)}.`;
    if (split.length) return `The jury is split between ${names(view.rivals.filter((r) => split.includes(r.id)))}.`;
    return 'The jury recommends none of them.';
  }
  if (state.phase === 'jury') return state.decided.length ? 'One juror has decided. The other is still reading.' : 'Two jurors are reading the evidence, separately.';
  if (state.phase === 'sabotage') return state.attacks.length ? `The Saboteur is writing ${state.attacks.length} attacks and trying them on every version.` : 'The Saboteur is studying every version, without names.';
  if (state.phase === 'collected') return state.struck ? 'The attacks have been run. Next, the verdict.' : 'Everyone is done, and the tests have been run.';
  const busy = (stage) => state.rivals.filter((r) => r.stage === stage);
  const parts = [];
  const add = (group, one, many) => group.length && parts.push(`${names(group)} ${group.length > 1 ? many : one}`);
  add(busy('waiting'), 'is reading the project', 'are reading the project');
  add([...busy('planning'), ...busy('building')], 'is building', 'are building');
  add(busy('testing'), 'is testing', 'are testing');
  if (!parts.length) return 'Everyone is done. The race is running their tests now.';
  return `${parts.map(start).join('. ')}.`;
}

// How long to wait before each event when a recorded race is played. Real gaps
// are squeezed, bursts are spread out, and jokes get time to be read.
export function pace(view) {
  let reading = 0;
  return view.events.map((event, i) => {
    const gap = i ? event.at - view.events[i - 1].at : 0;
    let wait = Math.min(1100, Math.max(gap / 9, 320));
    if (event.type === 'say') wait = Math.max(wait, reading);
    if (['finish', 'sabotage', 'called'].includes(event.type)) wait = Math.max(1500, reading);
    if (event.type === 'verdict') wait = Math.max(1800, reading);
    if (event.type === 'bet') wait = 3200;
    if (event.type === 'map') wait = view.verdict ? 5600 : 2000;
    if (event.type === 'graft') wait = 3800;
    if (event.type === 'graft-part') wait = 1500;
    if (['graft-checked', 'graft-struck', 'graft-verdict'].includes(event.type)) wait = Math.max(2000, reading);
    if (['choice', 'applied'].includes(event.type)) wait = 7000;
    reading = event.type === 'say' ? Math.min(4200, 1100 + event.text.length * 22) : Math.max(0, reading - wait);
    return Math.round(wait);
  });
}

const same = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\b(a|an|the)\b/g, '').replace(/\s+/g, ' ').trim();

// Turns the map into a real tree: shared decisions on the trunk, then one fork
// per question. Rivals travel together for as long as they chose the same.
export function forkTree(map, rivalIds, twin = {}) {
  const shared = map.filter((row) => row.result === 'agree');
  const groupsOf = (row, members) => {
    const groups = new Map();
    for (const id of members) {
      // A hybrid shares every decision with the version it grew from.
      const cell = row.cells[twin[id] || id];
      const key = cell ? same(cell.label) : `silent ${twin[id] || id}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(id);
    }
    return [...groups.values()];
  };
  // Forks that keep the most rivals together come first, so bundles stay
  // visible for longer. Otherwise the coordinator's order stands.
  const splits = map.filter((row) => row.result === 'split').map((row, i) => ({ row, i, groups: groupsOf(row, rivalIds).length })).sort((a, b) => a.groups - b.groups || a.i - b.i).map((s) => s.row);
  let bundles = [rivalIds];
  const levels = splits.map((row) => {
    bundles = bundles.flatMap((members) => groupsOf(row, members));
    return { row, bundles };
  });
  return { shared, levels, order: bundles.flat() };
}

export const SAMPLES = 110;

// A curve through every point that never doubles back, so it looks grown.
function curve(points) {
  const last = points.length - 1;
  const secant = points.slice(1).map((p, i) => (p.v - points[i].v) / Math.max(1, p.u - points[i].u));
  const slope = points.map((_, i) => {
    if (i === 0) return 0;
    if (i === last) return secant[last - 1] * 0.6;
    const [a, b] = [secant[i - 1], secant[i]];
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  });
  // Leaving the trunk, a bough heads outwards at once instead of turning slowly.
  const leaving = secant.findIndex((s) => Math.abs(s) > 0.02);
  const out = [];
  const total = points[last].u - points[0].u;
  let leg = 0;
  for (let i = 0; i <= SAMPLES; i += 1) {
    const u = points[0].u + (total * i) / SAMPLES;
    while (leg < last - 1 && u > points[leg + 1].u) leg += 1;
    const [a, b] = [points[leg], points[leg + 1]];
    const h = Math.max(1, b.u - a.u);
    const t = Math.min(1, Math.max(0, (u - a.u) / h));
    const [t2, t3] = [t * t, t * t * t];
    const setOff = leg === leaving && leg > 0 ? secant[leg] * 0.7 : slope[leg];
    out.push({ u, v: (2 * t3 - 3 * t2 + 1) * a.v + (t3 - 2 * t2 + t) * h * setOff + (-2 * t3 + 3 * t2) * b.v + (t3 - t2) * h * slope[leg + 1] });
  }
  return out;
}

// Straight, then 45 degrees, then straight, like the lines on a transit map.
function metro(points) {
  const corners = [points[0]];
  for (let i = 1; i < points.length; i += 1) {
    const [a, b] = [points[i - 1], points[i]];
    const across = Math.min(Math.abs(b.v - a.v), (b.u - a.u) * 0.86);
    if (across > 0.5) {
      const from = a.u + (b.u - a.u - across) * 0.42;
      corners.push({ u: from, v: a.v }, { u: from + across, v: b.v });
    }
    corners.push(b);
  }
  const out = [];
  const total = corners.at(-1).u - corners[0].u;
  let leg = 0;
  for (let i = 0; i <= SAMPLES; i += 1) {
    const u = corners[0].u + (total * i) / SAMPLES;
    while (leg < corners.length - 2 && u > corners[leg + 1].u) leg += 1;
    const [a, b] = [corners[leg], corners[leg + 1]];
    const t = b.u === a.u ? 1 : (u - a.u) / (b.u - a.u);
    out.push({ u, v: a.v + (b.v - a.v) * t });
  }
  return out;
}

const LABEL = { min: 128, max: 236 };

// Where everything goes. `up` grows from the bottom, otherwise left to right.
// u runs along the growth, v across it.
// Who gave how much. What exactly is one click away.
export function giversOf(graft) {
  const givers = new Map();
  for (const p of graft.parts) {
    const key = p.from || 'you';
    const giver = givers.get(key) || { id: key, color: p.color || null, parts: 0, in: 0, out: 0 };
    giver.parts += 1;
    if (p.did === 'left out') giver.out += 1;
    else if (p.did) giver.in += 1;
    givers.set(key, giver);
  }
  return [...givers.values()];
}

// "tiny" is for phones: no words, only the shape. A tap tells the rest.
export function layout(state, { width, height, up, rope = 5, lines = 'curve', tiny = false }) {
  const all = state.rivals.length;
  // Without a map there is no branch to graft anything onto.
  const graft = state.map ? state.graft : null;
  const ids = state.rivals.flatMap((r) => (graft?.base === r.id ? [r.id, 'hybrid'] : [r.id]));
  const tree = state.map ? forkTree(state.map, ids, graft ? { hybrid: graft.base } : {}) : null;
  if (graft) tree.levels.push({ row: { question: 'What did the hybrid take in?', cells: {}, graft: true }, bundles: (tree.levels.at(-1)?.bundles || [ids]).flatMap((b) => (b.includes('hybrid') && b.length > 1 ? [b.filter((id) => id !== 'hybrid'), ['hybrid']] : [b])) });
  const order = tree ? tree.levels.at(-1)?.bundles.flat() || tree.order : ids;
  const n = order.length;
  const real = (members) => members.filter((id) => id !== 'hybrid');
  // The graft needs less height than a decision that several rivals made.
  const rows = tree ? tree.levels.length - (graft && up ? 0.3 : 0) : Math.max(4, ...state.rivals.map((r) => r.decisions.length));
  const trunkStops = tree ? tree.shared.length : 0;

  // Sideways, the questions stand along the top.
  const top = tiny ? 12 : tree ? 92 : 40;
  const stop = up ? (tiny ? 30 : 64) : tiny ? 24 : 168;
  // Room to breathe comes first. If the window is smaller, the scene scrolls.
  let label;
  let W;
  let H;
  let root;
  let spread;
  let step;
  let crown;
  if (tiny) {
    label = 0;
    W = width;
    root = (up ? 50 : 22) + trunkStops * stop;
    spread = up ? 24 : 26;
    crown = up ? 160 : 136;
    H = up ? Math.max(height, root + spread + 38 * (rows + 0.1) + crown) : Math.max(height, 74 * n + top);
    step = up ? Math.min(96, (H - crown - root - spread) / (rows + 0.1)) : Math.max(22, (width - crown - root - spread) / (rows + 0.3));
  } else if (up) {
    label = Math.min(LABEL.max, Math.max(LABEL.min, (width - 48 - 36 * (n - 1)) / (n + 1)));
    W = Math.max(width, label * (n + 1) + 48 + 36 * (n - 1));
    crown = 172;
    root = Math.max(92, 44 + trunkStops * 64);
    spread = tree ? 34 : 40;
    step = Math.min(118, Math.max(tree ? 86 : 78, (height - crown - root - spread) / (rows + 0.1)));
    H = Math.max(height, root + spread + step * (rows + 0.1) + crown);
  } else {
    const row = Math.min(170, Math.max(112, (height - top) / n));
    H = Math.max(height, row * n + top);
    crown = 268;
    root = 50 + trunkStops * 168;
    spread = tree ? 60 : 96;
    step = Math.min(440, Math.max(tree ? 196 : 164, (width - crown - root - spread) / (rows + 0.3)));
    W = Math.max(width, root + spread + step * (rows + 0.3) + crown);
    label = Math.min(LABEL.max, step - 26);
  }
  const span = up ? W : H;
  const middle = up ? W / 2 : (H + top) / 2 - 14;
  const lane = (i) => {
    if (n === 1) return middle;
    if (!up) return top + (H - top) * ((i + 0.5) / n) - 14;
    const edge = tiny ? Math.max(50, width / (2 * n)) : label + 24;
    return edge + ((span - 2 * edge) * i) / (n - 1);
  };
  const laneOf = Object.fromEntries(order.map((id, i) => [id, lane(i)]));
  // Boughs fan out as they rise. Sideways looks go straight to their lane.
  const reach = up ? root + spread + step * (rows - 0.5) - root : 1;
  const fan = (u, v) => (up ? middle + (v - middle) * (0.5 + 0.5 * Math.min(1, Math.max(0, (u - root) / reach)) ** 0.8) : v);
  const offset = (members, id) => (members.indexOf(id) - (members.length - 1) / 2) * rope;
  const at = (u, v) => (up ? { x: v, y: H - 34 - u } : { x: 30 + u, y: v });

  const nodes = [];
  const levels = [];
  const paths = Object.fromEntries(order.map((id) => [id, [{ u: 0, v: middle + offset(order, id) }, { u: root, v: middle + offset(order, id) }]]));
  const marks = {};

  if (tree) {
    tree.shared.forEach((row, k) => {
      const u = up ? 40 + (k + 0.5) * stop - 10 : 20 + (k + 0.5) * stop;
      const ids = order.filter((id) => row.cells[id]);
      nodes.push({ key: `row:${row.question}`, kind: 'shared', ...at(u, middle), rivals: ids, label: `${row.cells[ids[0]].label}${ids.length < all ? ` (${ids.length} of ${all} said so)` : ''}`, question: row.question, row, wide: order.length * rope });
    });
    tree.levels.forEach(({ row, bundles }, k) => {
      const u = root + spread + step * (k + (row.graft && up ? 0.42 : 0.55));
      const level = { question: row.question, row, ...at(u, middle), nodes: [] };
      // Upright, the graft explains itself, and a question would only be in the way.
      if (!(row.graft && up) && !tiny) levels.push(level);
      for (const members of bundles) {
        const v = fan(u, members.reduce((sum, id) => sum + laneOf[id], 0) / members.length);
        for (const id of members) paths[id].push({ u, v: v + offset(members, id) });
        if (row.graft) {
          if (members[0] !== 'hybrid') continue;
          const node = { key: 'graft', kind: 'graft', ...at(u, v), rivals: ['hybrid'], label: '', question: row.question, givers: giversOf(graft) };
          nodes.push(node);
          level.nodes.push(node);
          continue;
        }
        const cell = row.cells[members[0]];
        const node = { key: `${k}:${members.join()}`, kind: cell ? 'split' : 'silent', ...at(u, v), rivals: real(members), label: cell?.label || 'not logged', question: row.question, row, decisions: members.map((id) => row.cells[id]?.decision).filter(Boolean) };
        nodes.push(node);
        level.nodes.push(node);
        for (const id of members) for (const name of row.cells[id]?.brokenBy || []) (marks[id] ||= {})[name] = u + (up ? 29 : 36);
      }
    });
  }

  const strands = order.map((id) => {
    const rival = id === 'hybrid' ? graft.rival : state.rivals.find((r) => r.id === id);
    const v = laneOf[id];
    const path = paths[id];
    if (!tree) {
      const first = root + spread;
      if (!up) path.push({ u: first, v });
      rival.decisions.forEach((d, k) => {
        const u = first + step * (k + 0.55);
        path.push({ u, v: fan(u, v) });
        nodes.push({ key: d.id, kind: 'own', ...at(u, fan(u, v)), rivals: [id], label: d.choice, question: d.question, decisions: [d.id] });
      });
      const grown = rival.decisions.length + ({ waiting: -0.05, planning: 0.05, building: 0.1, testing: 0.25, done: 0.4 }[rival.stage] ?? 0.1);
      // Sideways, the name needs to clear the last label.
      const u = first + step * (up ? Math.max(0.3, grown) : rival.decisions.length + 0.3);
      path.push({ u, v: fan(u, v) });
    } else {
      const u = root + spread + step * (rows + (up ? 0.1 : 0.25));
      path.push({ u, v: fan(u, v) });
    }
    const end = path.at(-1).u;
    const samples = (lines === 'metro' ? metro : curve)(path).map((p) => at(p.u, p.v));
    const share = (u) => Math.min(1, Math.max(0, u / end));
    // Without a map there's no telling which choice let an attack in, so the
    // damage shows near the end of the branch.
    const breaks = rival.breaks.map((b, k) => {
      const linked = marks[id]?.[b.name];
      const s = share(linked ?? end - (up ? 30 : 40) - k * 24 - (id === 'hybrid' && !up ? graft.closed.length * 28 : 0));
      return { ...b, s, linked: linked !== undefined };
    });
    const together = {};
    breaks.forEach((b) => {
      const key = b.s.toFixed(3);
      b.nth = together[key] = (together[key] ?? -1) + 1;
    });
    const scion = id === 'hybrid' && {
      graft: { at: share(root + spread + step * (tree.levels.length - 1 + (up ? 0.42 : 0.55))), colors: [...new Set(graft.parts.filter((p) => p.did !== 'left out' && p.color).map((p) => p.color))] },
      // Upright they sit side by side. Sideways they line up in front of the name.
      closed: graft.closed.map((a, k) => ({ name: a.name, title: a.title, nth: up ? k + (rival.breaks.length ? 1 : 0) : 0, s: share(end - (up ? 24 : 24 + k * 28)) })),
    };
    return { id, color: rival.color, ...scion, samples, tip: at(end, fan(end, v)), breaks, fork: share(root), side: up && v < middle - 1 && id !== 'hybrid' ? 'left' : 'right' };
  });

  // Labels lean outwards, and give way to the next branch.
  for (const node of nodes) {
    const across = up ? node.x : node.y;
    // A graft always grows to the right, so its words stand clear of it there.
    node.side = up && !['shared', 'graft'].includes(node.kind) && across < middle - 1 ? 'left' : 'right';
    node.room = label;
    node.push = up && node.kind === 'shared' ? (order.length * rope) / 2 + 16 : 0;
    if (!up) {
      // Leave room for the next stop, for lines that part, and for the names.
      const final = tree && node.kind !== 'shared' && tree.levels.at(-1).bundles.some((b) => node.key === `${tree.levels.length - 1}:${b.join()}`);
      node.room = node.kind === 'shared' ? 148 : Math.min(label, node.rivals.length > 1 && !final ? Math.max(118, step * 0.5) : final ? step * 0.7 : step - 26);
      continue;
    }
    // Other branches beside the label, over its whole height.
    const others = strands.flatMap((s) => s.samples.filter((p) => p.y > node.y - 16 && p.y < node.y + 50).map((p) => p.x));
    const gaps = others.map((x) => (node.side === 'left' ? node.x - x : x - node.x)).filter((d) => d > 74);
    const edge = node.side === 'left' ? node.x : W - node.x;
    node.room = Math.max(96, Math.min(label, edge - 30, ...gaps.map((d) => d - 36)));
    // Beside the trunk there is room to spare.
    if (node.kind === 'shared') node.room = Math.max(node.room, 214);
  }
  // The question goes into the widest space its answers leave free.
  if (up) {
    for (const level of levels) {
      const taken = level.nodes.map((n) => (n.side === 'left' ? [n.x - n.room - 20, n.x + 52] : [n.x - 52, n.x + n.room + 20])).sort((a, b) => a[0] - b[0]);
      let from = 16;
      let best = [0, 0];
      for (const [a, b] of [...taken, [W - 16, W]]) {
        const score = (gap) => Math.min(260, gap[1] - gap[0]) - Math.abs((gap[0] + gap[1]) / 2 - middle) * 0.12;
        if (score([from, a]) > score(best) || best[1] === 0) best = [from, a];
        from = Math.max(from, b);
      }
      level.x = (best[0] + best[1]) / 2;
      level.room = Math.max(130, Math.min(250, best[1] - best[0]));
    }
  } else for (const level of levels) level.room = Math.min(236, step - 22);
  const apart = n > 1 ? Math.abs(lane(1) - lane(0)) : 999;
  return { W, H, up, tiny, label, tight: tiny ? (up ? apart : 104) : up && apart < 196 ? apart : 0, root: at(0, middle), crotch: at(root, middle), strands, nodes, levels, step };
}

export const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

export function mixSamples(from, to, t) {
  if (!from || t >= 1) return to;
  return to.map((p, i) => ({ x: from[i].x + (p.x - from[i].x) * t, y: from[i].y + (p.y - from[i].y) * t }));
}
