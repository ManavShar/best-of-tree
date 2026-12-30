// One picture of a race, for places that can't play a replay. It uses the same
// arrangement and the same painters as the page, and adds the words.
import { layout, nowLine, statusOf, headline, bare } from './model.js';
import { LOOKS, mix } from './looks.js';
import { sign } from './symbols.js';

const WIDTH = 1600;
const HEIGHT = 900;

function wrap(ctx, text, width, most) {
  const lines = [''];
  for (const word of text.split(/\s+/)) {
    const longer = lines.at(-1) ? `${lines.at(-1)} ${word}` : word;
    if (!lines.at(-1) || ctx.measureText(longer).width <= width) lines[lines.length - 1] = longer;
    else lines.push(word);
  }
  if (lines.length <= most) return lines;
  const kept = lines.slice(0, most);
  let last = `${kept.at(-1)}…`;
  while (last.length > 2 && ctx.measureText(last).width > width) last = `${last.slice(0, -2).trimEnd()}…`;
  return [...kept.slice(0, -1), last];
}

// Even lines, so a title never ends in one lonely word.
function balanced(ctx, text, width, most) {
  const count = wrap(ctx, text, width, most).length;
  let narrow = width;
  while (count > 1 && narrow > width * 0.5 && wrap(ctx, text, narrow - 20, most + 1).length === count) narrow -= 20;
  return narrow;
}

export async function drawPoster(view, state, look) {
  const style = LOOKS[look];
  const css = getComputedStyle(document.documentElement);
  const color = (name) => css.getPropertyValue(`--${name}`).trim();
  const [title, body] = [color('title'), color('text')];
  await Promise.all([`20px ${title}`, `20px ${body}`, `bold 20px ${body}`, `italic 20px ${title}`].map((f) => document.fonts.load(f).catch(() => {})));

  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext('2d');
  const [ink, soft, bg, danger, accent, card] = ['ink', 'soft', 'bg', 'danger', 'accent', 'panel'].map(color);
  const slanted = look === 'ink' ? 'italic ' : '';
  const heavy = look === 'transit' ? 'bold ' : '';

  const write = (text, x, y, { font, fill = ink, width = 9999, most = 2, lead = 1.18, align = 'left', halo = true }) => {
    ctx.font = font;
    ctx.textAlign = align;
    ctx.textBaseline = 'top';
    const size = Number(/(\d+(?:\.\d+)?)px/.exec(font)[1]);
    const lines = wrap(ctx, text, width, most);
    lines.forEach((line, i) => {
      const at = y + i * size * lead;
      if (halo) {
        ctx.strokeStyle = bg;
        ctx.globalAlpha = 0.72;
        ctx.lineWidth = 5;
        ctx.lineJoin = 'round';
        ctx.strokeText(line, x, at);
        ctx.globalAlpha = 1;
      }
      ctx.fillStyle = fill;
      ctx.fillText(line, x, at);
    });
    return y + lines.length * size * lead;
  };
  const drawSign = (name, x, y, size, stroke) => {
    ctx.save();
    ctx.translate(x - size / 2, y - size / 2);
    ctx.scale(size / 24, size / 24);
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const part of sign(name).children) {
      const n = (key) => Number(part.getAttribute(key));
      ctx.lineWidth = n('stroke-width') || 2;
      if (part.tagName === 'path') ctx.stroke(new Path2D(part.getAttribute('d')));
      else {
        ctx.beginPath();
        if (part.tagName === 'circle') ctx.arc(n('cx'), n('cy'), n('r'), 0, Math.PI * 2);
        else ctx.roundRect(n('x'), n('y'), n('width'), n('height'), n('rx'));
        ctx.stroke();
      }
    }
    ctx.restore();
  };

  const floor = HEIGHT - (style.up ? 74 : 84);
  style.ground(ctx, WIDTH, HEIGHT, floor);

  // The header first, because the picture takes what is left.
  let y = 40;
  write('Best of Tree', 52, y, { font: `${heavy}22px ${title}`, fill: accent, halo: false });
  const task = headline(view.task).replace(/^./, (c) => c.toUpperCase());
  ctx.font = `${slanted}${heavy}44px ${title}`;
  y = write(task, 52, y + 32, { font: ctx.font, width: balanced(ctx, task, 1260, 2), most: 2, lead: 1.1, halo: false }) + 8;
  y = write(nowLine(view, state), 52, y, { font: `bold 27px ${body}`, halo: false });
  if (state.betting) y = write('Watch the replay and place your bet.', 52, y + 2, { font: `22px ${body}`, fill: soft, halo: false });
  const top = y + 12;

  const everyone = state.graft ? [...state.rivals, state.graft.rival] : state.rivals;
  // The biggest scale at which everything still fits.
  let scene;
  let zoom = 1.45;
  const options = { up: style.up, rope: style.rope, lines: style.lines };
  for (; zoom > 0.5; zoom -= 0.03) {
    scene = layout(state, { width: (WIDTH - 80) / zoom, height: (floor + (style.up ? 34 * zoom : 0) - top) / zoom, ...options });
    if (scene.W * zoom <= WIDTH - 78 && scene.H * zoom <= floor + (style.up ? 34 * zoom : 0) - top + 2) break;
  }
  for (const strand of scene.strands) {
    const rival = everyone.find((r) => r.id === strand.id);
    const failed = rival.result && !rival.passed;
    Object.assign(strand, { points: strand.samples, busy: false, leaf: rival.passed ? 1 : 0, out: rival.out ? (failed ? 0.75 : 1) : 0, pick: rival.pick ? 1 : rival.favourite ? 0.55 : 0, settled: state.judged ? 1 : 0 });
  }
  for (const node of scene.nodes) node.at = { x: node.x, y: node.y };
  ctx.save();
  ctx.translate(40, top);
  ctx.scale(zoom, zoom);
  style.draw(ctx, scene, 2.2);
  ctx.globalCompositeOperation = 'source-over';
  ctx.setLineDash([]);

  for (const node of scene.nodes) {
    const own = node.rivals.length === 1 ? everyone.find((r) => r.id === node.rivals[0]) : null;
    const dead = state.judged && node.rivals.every((id) => everyone.find((r) => r.id === id).out);
    const ring = dead ? color('quiet') : own ? own.color : color('shared');
    if (look !== 'transit' || node.kind === 'silent') {
      ctx.beginPath();
      ctx.arc(node.x, node.y, look === 'space' ? 5 : 6, 0, Math.PI * 2);
      ctx.fillStyle = look === 'space' ? '#ffffff' : look === 'ink' ? card : bg;
      ctx.setLineDash(node.kind === 'silent' ? [2, 3] : []);
      if (node.kind !== 'silent') ctx.fill();
      ctx.strokeStyle = look === 'ink' ? ink : ring;
      ctx.lineWidth = look === 'ink' ? 1.8 : 3;
      ctx.stroke();
      ctx.setLineDash([]);
    }
    const left = scene.up && node.side === 'left';
    const x = scene.up ? node.x + (left ? -17 : 17 + node.push) : node.x - 7;
    let at = scene.up ? node.y - 9 : node.y + (node.kind === 'shared' ? 33 : 17);
    const align = left ? 'right' : 'left';
    if (node.kind === 'graft') {
      for (const giver of node.givers) {
        ctx.beginPath();
        ctx.arc(x + 5, at + 8, 5, 0, Math.PI * 2);
        ctx.fillStyle = giver.color || accent;
        ctx.fill();
        at = write(`${giver.id === 'you' ? 'an own idea' : `from ${bare(everyone.find((r) => r.id === giver.id).name)}`}${giver.parts > 1 ? ` (${giver.parts})` : ''}`, x + 16, at, { font: `${look === 'ink' ? '' : 'bold '}15px ${body}`, fill: ink, most: 1, width: node.room });
      }
      continue;
    }
    if (node.kind === 'own' || node.kind === 'shared') at = write(node.question, x, at, { font: `${slanted}13.5px ${body}`, fill: soft, width: node.room, most: node.kind === 'own' ? 1 : 2, align });
    write(node.kind === 'silent' ? 'not logged' : node.label, x, at, { font: `${node.kind === 'silent' ? 'italic ' : look === 'ink' ? '' : 'bold '}16px ${body}`, fill: node.kind === 'silent' || dead ? soft : ink, width: node.room, most: node.kind === 'own' ? 2 : 3, align });
  }
  for (const level of scene.levels) {
    const font = `${slanted}${heavy}${look === 'transit' ? 15 : 17}px ${title}`;
    if (scene.up) {
      ctx.font = font;
      const lines = wrap(ctx, level.question, level.room, 3).length;
      write(level.question, level.x, level.y - (lines * 20) / 2 - 3, { font, fill: accent, width: level.room, most: 3, align: 'center' });
    } else if (look === 'transit') {
      ctx.font = font;
      const lines = wrap(ctx, level.question, level.room - 22, 3);
      ctx.fillStyle = ink;
      ctx.beginPath();
      ctx.roundRect(level.x - 10, 8, Math.max(...lines.map((l) => ctx.measureText(l).width)) + 22, lines.length * 17.7 + 11, 4);
      ctx.fill();
      write(level.question, level.x + 1, 15, { font, fill: '#ffffff', width: level.room - 22, most: 3, halo: false });
    } else write(level.question, level.x - 10, 8, { font, fill: accent, width: level.room, most: 3 });
  }
  for (const strand of scene.strands) {
    for (const c of strand.closed || []) {
      const p = strand.samples[Math.round(c.s * (strand.samples.length - 1))];
      const x = p.x - (scene.up ? c.nth * 27 : 0);
      ctx.beginPath();
      if (look === 'transit') ctx.roundRect(x - 13, p.y - 13, 26, 26, 6);
      else ctx.arc(x, p.y, 13, 0, Math.PI * 2);
      ctx.fillStyle = '#58c77a';
      ctx.fill();
      ctx.strokeStyle = '#0d2b18';
      ctx.lineWidth = 2;
      ctx.stroke();
      drawSign('check', x, p.y, 18, '#06170c');
    }
    for (const b of strand.breaks) {
      const p = strand.samples[Math.round(b.s * (strand.samples.length - 1))];
      const push = b.nth * 27;
      const x = p.x + (scene.up ? (strand.side === 'left' ? push : -push) : push);
      const serious = b.severity === 'serious';
      ctx.beginPath();
      if (look === 'transit') ctx.roundRect(x - 13, p.y - 13, 26, 26, 6);
      else ctx.arc(x, p.y, 13, 0, Math.PI * 2);
      ctx.fillStyle = serious ? danger : card;
      ctx.fill();
      ctx.strokeStyle = serious ? bg : danger;
      ctx.lineWidth = 2.2;
      ctx.stroke();
      drawSign('crack', x, p.y, 18, serious ? (look === 'transit' || look === 'ink' ? '#ffffff' : '#180502') : danger);
    }
    const rival = everyone.find((r) => r.id === strand.id);
    const [words, kind] = statusOf(rival, state);
    const picked = kind === 'pick';
    const small = scene.tight > 0;
    const [big, sub, badge, height] = small ? [14, 13, 27, 38] : [17, 14, 34, 46];
    const name = small ? rival.name.replace(/^The /, '') : rival.name;
    ctx.font = `${heavy}${big}px ${title}`;
    const long = ctx.measureText(name).width;
    ctx.font = `bold ${sub}px ${body}`;
    const wide = Math.min(small ? scene.tight - 8 : 999, Math.max(long, ctx.measureText(words).width) + badge + 32);
    const [x, yy] = scene.up ? [strand.tip.x - wide / 2, strand.tip.y - 66 - height] : [strand.tip.x + 18, strand.tip.y - height / 2];
    const round = { tree: height / 2, space: height / 2, transit: 8, ink: 2 }[look];
    ctx.beginPath();
    ctx.roundRect(x, yy, wide, height, round);
    ctx.fillStyle = picked ? rival.color : card;
    ctx.fill();
    ctx.strokeStyle = kind === 'out' ? danger : look === 'ink' ? ink : picked ? ink : mix(rival.color, '#10151a', look === 'transit' ? 0.35 : 0.2);
    ctx.lineWidth = look === 'transit' ? 2 : 1.5;
    ctx.stroke();
    ctx.beginPath();
    if (look === 'transit') ctx.roundRect(x + 6, yy + (height - badge) / 2, badge, badge, 6);
    else ctx.arc(x + 6 + badge / 2, yy + height / 2, badge / 2, 0, Math.PI * 2);
    ctx.fillStyle = picked ? '#0b1417' : kind === 'out' ? color('quiet') : rival.color;
    ctx.fill();
    drawSign(picked ? 'pick' : rival.id, x + 6 + badge / 2, yy + height / 2, badge * 0.62, picked ? rival.color : '#0b1417');
    const tx = x + badge + 14;
    write(name, tx, yy + (small ? 5 : 6), { font: `${heavy}${big}px ${title}`, fill: picked ? '#0b1417' : ink, most: 1, width: wide - badge - 20, halo: false });
    write(words, tx, yy + (small ? 20 : 25), { font: `${kind === 'out' || picked ? 'bold ' : ''}${slanted}${sub}px ${body}`, fill: picked ? '#0b1417' : kind === 'out' ? danger : soft, most: 1, halo: false });
  }
  ctx.restore();

  const hit = state.rivals.filter((r) => r.breaks.length).length;
  const attacked = !state.struck ? '' : hit ? `The Saboteur got into ${hit} of ${Object.keys(state.attacks[0]?.results || {}).length} versions.` : 'The Saboteur got into none of them.';
  const under = HEIGHT - (look === 'ink' ? 56 : 50);
  if (attacked) write(attacked, 52, under, { font: `22px ${body}`, fill: soft, halo: false });
  write('github.com/ManavShar/best-of-tree', WIDTH - 52, under, { font: `22px ${body}`, fill: soft, align: 'right', halo: false });
  return canvas;
}
