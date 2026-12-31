// Four ways to draw the same race. Each look gets the same scene and the same
// numbers: how alive a branch is, how broken, and how much the jury liked it.

const TAU = Math.PI * 2;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (t) => t * t * (3 - 2 * t);

export function seeded(text) {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), h | 1);
    h ^= h + Math.imul(h ^ (h >>> 7), h | 61);
    return ((h ^ (h >>> 14)) >>> 0) / 4294967296;
  };
}

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
export function mix(a, b, t) {
  const [x, y] = [rgb(a), rgb(b)];
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * clamp(t)).toString(16).padStart(2, '0')).join('')}`;
}
const fade = (hex, alpha) => `rgba(${rgb(hex).join(',')},${clamp(alpha)})`;

function trace(ctx, points, from = 0, to = points.length - 1) {
  ctx.beginPath();
  for (let i = Math.max(0, Math.floor(from)); i <= Math.min(points.length - 1, Math.ceil(to)); i += 1) ctx[i === Math.floor(from) ? 'moveTo' : 'lineTo'](points[i].x, points[i].y);
}
function normals(points) {
  return points.map((p, i) => {
    const a = points[Math.max(0, i - 1)];
    const b = points[Math.min(points.length - 1, i + 1)];
    const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { x: -(b.y - a.y) / d, y: (b.x - a.x) / d };
  });
}
// A band that can change its width along the way.
function ribbon(ctx, points, norms, width, from = 0, to = points.length - 1) {
  ctx.beginPath();
  for (let i = from; i <= to; i += 1) ctx.lineTo(points[i].x + norms[i].x * width(i), points[i].y + norms[i].y * width(i));
  for (let i = to; i >= from; i -= 1) ctx.lineTo(points[i].x - norms[i].x * width(i), points[i].y - norms[i].y * width(i));
  ctx.closePath();
}
const breakIndex = (strand) => (strand.breaks.length ? Math.round(Math.min(...strand.breaks.map((b) => b.s)) * (strand.points.length - 1)) : Math.round(strand.points.length * 0.45));

// ---------------------------------------------------------------- the tree

const TREE = {
  up: true,
  rope: 9,
  lines: 'curve',
  danger: '#ff8a4c',
  ground(ctx, w, h, horizon) {
    const sky = ctx.createLinearGradient(0, 0, 0, horizon);
    sky.addColorStop(0, '#071521');
    sky.addColorStop(0.55, '#0c2b33');
    sky.addColorStop(1, '#1f5a50');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
    const rnd = seeded('night');
    for (let i = 0; i < 90; i += 1) {
      ctx.fillStyle = `rgba(226,240,232,${0.12 + rnd() * 0.5})`;
      const s = 0.5 + rnd() * 1.1;
      ctx.fillRect(rnd() * w, rnd() * horizon * 0.62, s, s);
    }
    // On a phone it stays small, and out of the way of the title.
    const mx = w * (w < 640 ? 0.93 : 0.915);
    const my = w < 640 ? 24 : horizon * 0.27;
    const r = w < 640 ? 15 : Math.min(w, h) * 0.085;
    const halo = ctx.createRadialGradient(mx, my, r * 0.8, mx, my, r * 7);
    halo.addColorStop(0, 'rgba(244,236,198,.2)');
    halo.addColorStop(1, 'rgba(244,236,198,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, w, h);
    const disc = ctx.createLinearGradient(mx - r, my - r, mx + r, my + r);
    disc.addColorStop(0, '#f4edca');
    disc.addColorStop(1, '#b9bf9e');
    ctx.fillStyle = disc;
    ctx.beginPath();
    ctx.arc(mx, my, r, 0, TAU);
    ctx.fill();
    // Air glows behind the crown, so the tree stands out from the night.
    const air = ctx.createRadialGradient(w / 2, horizon * 0.62, 0, w / 2, horizon * 0.62, w * 0.46);
    air.addColorStop(0, 'rgba(94,176,146,.27)');
    air.addColorStop(1, 'rgba(94,176,146,0)');
    ctx.fillStyle = air;
    ctx.fillRect(0, 0, w, h);
    [['#1b4e48', 0.2, 60, 1.7], ['#133d3a', 0.11, 44, 2.6], ['#0c2c2a', 0.045, 30, 3.8]].forEach(([color, lift, tall, waves], k) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let x = 0; x <= w + 12; x += 12) ctx.lineTo(x, horizon - h * lift - Math.sin((x / w) * waves * 3.1 + k * 2.1) * tall * 0.6 - Math.sin((x / w) * waves * 7.3 + k) * tall * 0.2);
      ctx.lineTo(w, h);
      ctx.fill();
    });
    const soil = ctx.createLinearGradient(0, horizon - 40, 0, h);
    soil.addColorStop(0, '#0d2a20');
    soil.addColorStop(0.35, '#0a1c17');
    soil.addColorStop(1, '#060f0e');
    ctx.fillStyle = soil;
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let x = 0; x <= w + 12; x += 12) ctx.lineTo(x, horizon - 14 - Math.exp(-(((x - w / 2) / (w * 0.24)) ** 2)) * 22 + Math.sin(x / 60) * 2);
    ctx.lineTo(w, h);
    ctx.fill();
  },
  draw(ctx, scene, t) {
    const n = scene.strands.length;
    const thick = clamp(23 - n * 1.7, 9.5, 19);
    const trunkTop = scene.crotch.y;
    const base = scene.root.y;
    const paths = scene.strands.map((strand, k) => {
      // Braid the strands around each other until they part.
      const points = strand.points.map((p, i) => {
        const up = clamp((base - p.y) / Math.max(60, base - trunkTop + 36));
        const hold = 1 - smooth(up);
        // One full twist, arranged so everyone leaves on their own side.
        const lane = n > 1 ? (k - (n - 1) / 2) / ((n - 1) / 2) : 0;
        const turn = (up - 0.62) * 5.2 + Math.asin(lane * 0.94);
        const flare = Math.exp(-up * 7) * (k - (n - 1) / 2) * (30 - n * 2);
        const lean = Math.sin(i * 0.1 + k * 2.3) * 4 * smooth(clamp((i / strand.points.length - 0.25) * 2));
        return { x: p.x + Math.sin(turn) * (8 + n * 2.4) * hold + flare + lean, y: p.y, depth: Math.cos(turn) * hold };
      });
      return { strand, points, norms: normals(points), k };
    });
    const last = scene.strands[0].points.length - 1;
    const width = (i) => thick * (1 - 0.78 * smooth(i / last) ** 0.85) + Math.exp(-i / 4) * 9;

    ctx.fillStyle = 'rgba(2,8,8,.55)';
    ctx.beginPath();
    ctx.ellipse(scene.root.x, base + 8, 96 + n * 14, 13, 0, 0, TAU);
    ctx.fill();
    // The heartwood everyone's branch grows around.
    const half = 13 + n * 4;
    const rise = base - trunkTop;
    const wood = ctx.createLinearGradient(scene.root.x - half * 1.5, 0, scene.root.x + half * 1.5, 0);
    wood.addColorStop(0, '#17110e');
    wood.addColorStop(0.62, '#3a2a21');
    wood.addColorStop(1, '#1d1512');
    ctx.fillStyle = wood;
    ctx.beginPath();
    ctx.moveTo(scene.root.x - half * 2.7, base + 9);
    ctx.bezierCurveTo(scene.root.x - half * 1.1, base - 4, scene.root.x - half, base - rise * 0.35, scene.root.x - half * 0.72, trunkTop - 8);
    ctx.lineTo(scene.root.x + half * 0.72, trunkTop - 8);
    ctx.bezierCurveTo(scene.root.x + half, base - rise * 0.35, scene.root.x + half * 1.1, base - 4, scene.root.x + half * 2.7, base + 9);
    ctx.fill();

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const { strand, points } of paths) {
      const glow = (1 - strand.out) * (0.6 + strand.pick * 0.7);
      ctx.globalCompositeOperation = 'lighter';
      for (const [w, a] of [[62, 0.03], [38, 0.045], [24, 0.075]]) {
        trace(ctx, points, 4);
        ctx.strokeStyle = fade(strand.color, a * glow);
        ctx.lineWidth = w;
        ctx.stroke();
      }
      ctx.globalCompositeOperation = 'source-over';
    }
    const twigs = paths.map((p) => twigsOf(scene, p, width));
    // Strands behind the trunk first, so the braid reads as a braid.
    for (const { strand, points, norms, k } of [...paths].sort((a, b) => a.points[8].depth - b.points[8].depth)) {
      const dead = strand.out;
      const bark = mix(mix(strand.color, '#20130d', 0.72), '#2a211d', dead);
      const lit = mix(strand.color, '#6a564a', dead);
      for (const twig of twigs[k]) {
        ctx.beginPath();
        ctx.moveTo(twig.x, twig.y);
        ctx.quadraticCurveTo(twig.cx, twig.cy, twig.ex, twig.ey);
        ctx.strokeStyle = bark;
        ctx.lineWidth = twig.w + 1.4;
        ctx.stroke();
        ctx.strokeStyle = fade(lit, 0.5);
        ctx.lineWidth = Math.max(0.8, twig.w * 0.4);
        ctx.stroke();
      }
      ribbon(ctx, points, norms, (i) => width(i) / 2 + 1.8);
      ctx.fillStyle = 'rgba(4,12,12,.8)';
      ctx.fill();
      ribbon(ctx, points, norms, (i) => width(i) / 2);
      ctx.fillStyle = bark;
      ctx.fill();
      for (const [side, alpha, w] of [[0.27, 0.95, 2.6], [-0.06, 0.34, 1.3], [-0.3, 0.2, 1]]) {
        ctx.beginPath();
        points.forEach((p, i) => ctx.lineTo(p.x + norms[i].x * width(i) * side, p.y + norms[i].y * width(i) * side));
        ctx.strokeStyle = fade(lit, alpha * (1 - dead * 0.5));
        ctx.lineWidth = w;
        ctx.stroke();
      }
      // Sap rises for as long as a rival is at work.
      if (strand.busy && dead < 0.1) {
        ctx.globalCompositeOperation = 'lighter';
        for (let q = 0; q < 3; q += 1) {
          const at = ((t * 0.1 + q / 3 + k * 0.13) % 1) * last;
          const p = points[Math.floor(at)];
          for (const [r, a] of [[10, 0.12], [5, 0.35], [2.2, 0.9]]) {
            ctx.fillStyle = fade(mix(strand.color, '#ffffff', 0.45), a);
            ctx.beginPath();
            ctx.arc(p.x, p.y, r, 0, TAU);
            ctx.fill();
          }
        }
        ctx.globalCompositeOperation = 'source-over';
      }
    }
    for (const { strand, points, norms } of paths) if (strand.graft) tie(ctx, points, norms, width, Math.round((strand.graft.at - 0.05) * last), '#f0dfb8', 'rgba(4,12,12,.75)');
    for (const p of paths) foliage(ctx, scene, p, twigs[p.k], t);
  },
};

// Twigs grow where no label needs the space, and in a spray at the tip.
// Past the graft, a hybrid wears the colours of everyone who gave something.
const tinted = (strand, s, i) => {
  const { graft } = strand;
  return graft && s >= graft.at ? [strand.color, ...graft.colors][i % (graft.colors.length + 1)] : strand.color;
};

// The string that holds a graft while it grows together.
function tie(ctx, points, norms, width, at, color, outline) {
  for (const [w, stroke] of [[5.4, outline], [2.8, color]]) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = w;
    for (let k = -2; k <= 2; k += 1) {
      const i = Math.min(points.length - 1, Math.max(0, at + k * 2));
      const half = width(i) / 2 + 4;
      const [p, m] = [points[i], norms[i]];
      ctx.beginPath();
      ctx.moveTo(p.x - m.x * half, p.y - m.y * half + 2);
      ctx.lineTo(p.x + m.x * half, p.y + m.y * half - 2);
      ctx.stroke();
    }
  }
}

function twigsOf(scene, { strand, points, norms }, width) {
  const rnd = seeded(`twigs ${strand.id}`);
  const last = points.length - 1;
  const from = strand.graft ? strand.graft.at : Math.max(0.36, strand.fork + 0.14);
  const out = [];
  const grow = (at, angle, length, bend) => {
    const p = points[at];
    const [ex, ey] = [p.x + Math.cos(angle) * length, p.y + Math.sin(angle) * length];
    out.push({ x: p.x, y: p.y, cx: (p.x + ex) / 2 - Math.sin(angle) * bend, cy: (p.y + ey) / 2 + Math.cos(angle) * bend, ex, ey, w: Math.max(1.4, width(at) * 0.36), length, s: at / last });
  };
  const free = strand.side === 'left' ? 1 : -1;
  for (let i = 0; i < 7; i += 1) {
    const at = Math.round((from + ((1 - from) * (i + 0.3 + rnd() * 0.5)) / 7.4) * last);
    const outwards = Math.atan2(norms[at].y, norms[at].x);
    // Normals point to one side only, so turn them towards the free one.
    const facing = Math.sign(Math.cos(outwards)) === free ? outwards : outwards + Math.PI;
    grow(at, facing - free * (0.45 + rnd() * 0.5), (24 + rnd() * 26) * (scene.tiny ? 0.6 : 1), (rnd() - 0.5) * 16);
  }
  for (const a of [-2.75, -2.25, -1.85, -1.5, -1.15, -0.8, -0.35]) grow(last - Math.round(rnd() * 5), a + (rnd() - 0.5) * 0.25, (26 + rnd() * 24) * (scene.tiny ? 0.6 : 1), (rnd() - 0.5) * 14);
  return out;
}

function leafShape(ctx, size) {
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(size * 0.45, -size * 0.6, size * 1.2, 0);
  ctx.quadraticCurveTo(size * 0.45, size * 0.6, 0, 0);
}
function flower(ctx, r, petal, heart) {
  ctx.fillStyle = petal;
  for (let i = 0; i < 5; i += 1) {
    const a = (i / 5) * TAU;
    ctx.beginPath();
    ctx.ellipse(Math.cos(a) * r * 0.62, Math.sin(a) * r * 0.62, r * 0.56, r * 0.4, a, 0, TAU);
    ctx.fill();
  }
  ctx.fillStyle = heart;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.26, 0, TAU);
  ctx.fill();
}

function foliage(ctx, scene, { strand, points }, twigs, t) {
  if (strand.leaf < 0.01) return;
  const rnd = seeded(`leaves ${strand.id}`);
  const last = points.length - 1;
  const floor = scene.root.y + 4;
  const each = scene.strands.length > 5 ? 10 : 15;
  const flowers = [];
  twigs.forEach((twig, q) => {
    const crown = q >= 7;
    for (let i = 0; i < each; i += 1) {
      const s = 0.25 + (i / each) * 0.85;
      const lag = rnd();
      const tone = rnd();
      const spread = (rnd() - 0.5) * (crown ? 34 : 20) * (scene.tiny ? 0.65 : 1);
      const drift = (rnd() - 0.5) * 190;
      const rest = rnd() * 11;
      const size = (9.5 + rnd() * 8) * (scene.tiny ? 0.72 : 1);
      const spin = (rnd() - 0.5) * 1.9;
      const grown = smooth(clamp(strand.leaf * 1.7 - lag * 0.7));
      if (grown <= 0.02) continue;
      const along = Math.atan2(twig.ey - twig.y, twig.ex - twig.x);
      const a = (1 - s) ** 2;
      const b = 2 * s * (1 - s);
      const c = s * s;
      let x = a * twig.x + b * twig.cx + c * twig.ex - Math.sin(along) * spread;
      let y = a * twig.y + b * twig.cy + c * twig.ey + Math.cos(along) * spread;
      let turn = along + spin + Math.sin(t * 0.9 + i + q) * 0.08;
      const fall = smooth(clamp(strand.out * 1.8 - lag * 0.8));
      if (fall > 0) {
        x += (drift + Math.sin(fall * 9 + i) * 22) * fall;
        y += (floor - rest - y) * fall;
        turn += fall * (4 + lag * 5);
      }
      // Deep leaves first, bright ones on top, which gives the crown its depth.
      const depth = i / each;
      const color = mix(mix(tinted(strand, twig.s, i + q), depth < 0.5 ? '#0c332f' : '#fffde4', depth < 0.5 ? 0.58 - depth * 0.75 : (depth - 0.5) * 0.35 + tone * 0.18), '#4a3325', fall * 0.86);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(turn);
      leafShape(ctx, size * grown);
      ctx.fillStyle = color;
      ctx.fill();
      if (depth > 0.4) {
        ctx.strokeStyle = fade('#0c332f', 0.32 * (1 - fall));
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.moveTo(1, 0);
        ctx.lineTo(size * grown, 0);
        ctx.stroke();
      }
      ctx.restore();
      if (strand.pick > 0 && depth > 0.35 && i % 3 === 0) flowers.push({ x, y, r: (7 + tone * 6) * smooth(clamp(strand.pick * 1.6 - lag * 0.6)), turn, tone });
    }
  });
  if (strand.pick > 0.01) {
    const tip = points[last];
    ctx.globalCompositeOperation = 'lighter';
    const halo = ctx.createRadialGradient(tip.x, tip.y, 4, tip.x, tip.y, 150);
    halo.addColorStop(0, `rgba(255,232,206,${0.36 * strand.pick})`);
    halo.addColorStop(1, 'rgba(255,232,206,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(tip.x - 150, tip.y - 150, 300, 300);
    ctx.globalCompositeOperation = 'source-over';
    for (const f of flowers) {
      ctx.save();
      ctx.translate(f.x, f.y);
      ctx.rotate(f.turn);
      flower(ctx, f.r, f.tone < 0.55 ? '#fff8ee' : '#ffd5da', '#f2a63b');
      ctx.restore();
    }
    for (let i = 0; i < 11; i += 1) {
      const life = (t * 0.05 + i / 11) % 1;
      ctx.save();
      ctx.translate(tip.x + Math.sin(life * 7 + i * 2) * 46 + (i - 5) * 19, tip.y + life * (floor - tip.y));
      ctx.rotate(life * 8 + i);
      ctx.fillStyle = `rgba(255,232,226,${0.8 * strand.pick * Math.sin(life * Math.PI)})`;
      ctx.beginPath();
      ctx.ellipse(0, 0, 4.6, 2.8, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
  }
}

// ---------------------------------------------------------------- space

const SPACE = {
  up: false,
  rope: 7,
  lines: 'curve',
  danger: '#ff5f6d',
  ground(ctx, w, h) {
    ctx.fillStyle = '#04060d';
    ctx.fillRect(0, 0, w, h);
    for (const [x, y, r, color, a] of [[0.12, 0.85, 0.6, '#0f3a52', 0.55], [0.72, 0.1, 0.55, '#5a2414', 0.4], [0.95, 0.8, 0.5, '#0d4a48', 0.42], [0.42, 0.42, 0.34, '#13203f', 0.6]]) {
      const cloud = ctx.createRadialGradient(x * w, y * h, 0, x * w, y * h, r * w);
      cloud.addColorStop(0, fade(color, a));
      cloud.addColorStop(1, fade(color, 0));
      ctx.fillStyle = cloud;
      ctx.fillRect(0, 0, w, h);
    }
    const rnd = seeded('stars');
    for (let i = 0; i < 340; i += 1) {
      const big = rnd() ** 7;
      ctx.fillStyle = `rgba(${rnd() < 0.2 ? '255,214,180' : '214,232,255'},${0.14 + rnd() * 0.5 + big * 0.3})`;
      ctx.beginPath();
      ctx.arc(rnd() * w, rnd() * h, 0.4 + big * 1.6, 0, TAU);
      ctx.fill();
    }
  },
  draw(ctx, scene, t) {
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const last = scene.strands[0].points.length - 1;
    scene.strands.forEach((strand, k) => {
      const { points } = strand;
      const norms = normals(points);
      const cut = strand.out > 0 ? breakIndex(strand) : last;
      const power = (0.5 + strand.leaf * 0.5 + strand.pick * 0.55) * (1 - strand.out * 0.62);
      const threads = 7;
      for (let j = 0; j < threads; j += 1) {
        const lane = j - (threads - 1) / 2;
        ctx.beginPath();
        for (let i = 0; i <= last; i += 1) {
          const past = clamp((i - cut) / 26) * strand.out;
          const sway = Math.sin(i * 0.13 + j * 1.9 + t * 0.5 + k) * (1.6 + strand.pick) + lane * (1.1 + strand.pick * 0.7);
          const fray = past * past * (lane * 26 + Math.sin(j * 7.1 + i * 0.2) * 14);
          if (past >= 1) break;
          ctx.lineTo(points[i].x + norms[i].x * (sway + fray), points[i].y + norms[i].y * (sway + fray));
        }
        ctx.strokeStyle = fade(mix(strand.color, '#8a8fa3', strand.out * 0.7), 0.42 * power);
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      for (const [w, a] of [[26, 0.05], [12, 0.1], [2.4, 0.85]]) {
        trace(ctx, points, 0, strand.out > 0 ? last - (last - cut) * strand.out : last);
        ctx.strokeStyle = fade(w < 3 ? mix(strand.color, '#ffffff', 0.25 + strand.pick * 0.4) : strand.color, a * power);
        ctx.lineWidth = w * (1 + strand.pick * 0.5);
        ctx.stroke();
      }
      // Where the beams of others join, their colours run along with it.
      if (strand.graft && strand.out < 0.5) {
        const join = Math.round(strand.graft.at * last);
        strand.graft.colors.forEach((color, j) => {
          const side = (j % 2 ? 1 : -1) * (3.2 + Math.floor(j / 2) * 3);
          ctx.beginPath();
          for (let i = join - 9; i <= last; i += 1) {
            const near = 1 + 6 * (1 - smooth(clamp((i - join + 9) / 9)));
            ctx.lineTo(points[i].x + norms[i].x * side * near, points[i].y + norms[i].y * side * near);
          }
          for (const [w, a] of [[9, 0.12], [2, 0.95]]) {
            ctx.strokeStyle = fade(color, a);
            ctx.lineWidth = w;
            ctx.stroke();
          }
        });
        const p = points[join];
        const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, 22);
        glow.addColorStop(0, 'rgba(255,255,255,.85)');
        glow.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = glow;
        ctx.fillRect(p.x - 22, p.y - 22, 44, 44);
      }
      // Light travels along living threads.
      const pulses = strand.out > 0.5 ? 0 : strand.busy ? 3 : 1 + Math.round(strand.leaf + strand.pick * 3);
      for (let q = 0; q < pulses; q += 1) {
        const at = ((t * (0.12 + strand.pick * 0.05) + q / pulses + k * 0.17) % 1) * last;
        for (let e = 0; e < 7; e += 1) {
          const p = points[Math.max(0, Math.floor(at - e * 0.9))];
          ctx.fillStyle = fade(mix(strand.color, '#ffffff', 0.7), (0.75 - e * 0.1) * power);
          ctx.beginPath();
          ctx.arc(p.x, p.y, 2.6 - e * 0.3, 0, TAU);
          ctx.fill();
        }
      }
      const tip = points[last];
      if (strand.out < 0.9) {
        const r = 16 + strand.pick * 74 + Math.sin(t * 1.4 + k) * 2;
        const star = ctx.createRadialGradient(tip.x, tip.y, 0, tip.x, tip.y, r);
        star.addColorStop(0, `rgba(255,255,255,${0.9 * (1 - strand.out)})`);
        star.addColorStop(0.18, fade(mix(strand.color, '#ffffff', 0.35), 0.5 * (1 - strand.out)));
        star.addColorStop(1, fade(strand.color, 0));
        ctx.fillStyle = star;
        ctx.fillRect(tip.x - r, tip.y - r, r * 2, r * 2);
        if (strand.pick > 0.05) {
          for (const [dx, dy, long] of [[1, 0, 130], [0, 1, 74]]) {
            const ray = ctx.createLinearGradient(tip.x - dx * long, tip.y - dy * long, tip.x + dx * long, tip.y + dy * long);
            ray.addColorStop(0, 'rgba(255,255,255,0)');
            ray.addColorStop(0.5, `rgba(255,250,235,${0.85 * strand.pick})`);
            ray.addColorStop(1, 'rgba(255,255,255,0)');
            ctx.strokeStyle = ray;
            ctx.lineWidth = 1.8;
            ctx.beginPath();
            ctx.moveTo(tip.x - dx * long * strand.pick, tip.y - dy * long * strand.pick);
            ctx.lineTo(tip.x + dx * long * strand.pick, tip.y + dy * long * strand.pick);
            ctx.stroke();
          }
        }
      }
    });
    const seed = ctx.createRadialGradient(scene.root.x, scene.root.y, 0, scene.root.x, scene.root.y, 54);
    seed.addColorStop(0, 'rgba(255,255,255,.95)');
    seed.addColorStop(0.2, 'rgba(200,226,255,.5)');
    seed.addColorStop(1, 'rgba(120,170,255,0)');
    ctx.fillStyle = seed;
    ctx.fillRect(scene.root.x - 54, scene.root.y - 54, 108, 108);
    ctx.globalCompositeOperation = 'source-over';
  },
};

// ---------------------------------------------------------------- transit

const TRANSIT = {
  up: false,
  rope: 13,
  lines: 'metro',
  danger: '#c8102e',
  ground(ctx, w, h) {
    ctx.fillStyle = '#fbfaf6';
    ctx.fillRect(0, 0, w, h);
    // A river and two parks, as every city map has.
    ctx.strokeStyle = '#d3e8f2';
    ctx.lineWidth = Math.max(34, h * 0.075);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'butt';
    ctx.beginPath();
    ctx.moveTo(-60, h * 0.78);
    for (const [x, y] of [[0.16, 0.78], [0.3, 0.55], [0.56, 0.55], [0.69, 0.33], [1.08, 0.33]]) ctx.lineTo(x * w, y * h);
    ctx.stroke();
    ctx.fillStyle = '#e4efd6';
    for (const [x, y, pw, ph] of [[0.06, 0.2, 0.13, 0.16], [0.76, 0.6, 0.15, 0.2]]) {
      ctx.beginPath();
      ctx.roundRect(x * w, y * h, pw * w, ph * h, 26);
      ctx.fill();
    }
  },
  draw(ctx, scene) {
    ctx.lineJoin = 'round';
    ctx.lineCap = 'butt';
    const wide = 9;
    const last = scene.strands[0].points.length - 1;
    for (const strand of scene.strands) {
      const { points } = strand;
      const color = mix(strand.color, '#101418', 0.2);
      const cut = strand.out > 0 ? breakIndex(strand) : last;
      const alive = Math.round(last - (last - cut) * strand.out);
      trace(ctx, points, 0);
      ctx.strokeStyle = '#fbfaf6';
      ctx.lineWidth = wide + 4;
      ctx.stroke();
      if (alive < last) {
        trace(ctx, points, alive);
        ctx.strokeStyle = '#c9c8c3';
        ctx.lineWidth = wide;
        ctx.stroke();
        ctx.setLineDash([3, 5]);
        ctx.strokeStyle = '#fbfaf6';
        ctx.lineWidth = wide - 2;
        ctx.stroke();
        ctx.setLineDash([]);
      }
      trace(ctx, points, 0, alive);
      ctx.strokeStyle = color;
      ctx.lineWidth = wide + strand.pick * 3;
      ctx.stroke();
      // From the interchange on, it carries the colours of the lines that met.
      if (strand.graft && strand.out < 0.5) {
        const norms = normals(points);
        const colors = [strand.color, ...strand.graft.colors];
        const stripe = (wide + strand.pick * 3) / colors.length;
        colors.forEach((c, j) => {
          const off = (j - (colors.length - 1) / 2) * stripe;
          ctx.beginPath();
          for (let i = Math.round(strand.graft.at * last); i <= last; i += 1) ctx.lineTo(points[i].x + norms[i].x * off, points[i].y + norms[i].y * off);
          ctx.strokeStyle = mix(c, '#101418', 0.2);
          ctx.lineWidth = stripe + 0.4;
          ctx.stroke();
        });
        trace(ctx, points, 0, alive);
      }
      // Not opened yet: a line without passing tests is still being built.
      if (strand.leaf < 0.98 && strand.out < 0.5) {
        ctx.setLineDash([10, 7]);
        ctx.strokeStyle = fade('#fbfaf6', 1 - strand.leaf);
        ctx.lineWidth = wide - 4.5;
        ctx.stroke();
        ctx.setLineDash([]);
      }
      if (strand.pick > 0.02 && !strand.graft) {
        ctx.strokeStyle = fade('#ffffff', strand.pick);
        ctx.lineWidth = 2.6;
        ctx.stroke();
      }
      const [a, b] = [points[last - 1], points[last]];
      const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const [nx, ny] = [-(b.y - a.y) / d, (b.x - a.x) / d];
      ctx.strokeStyle = strand.out > 0.5 ? '#9b9a95' : color;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(b.x - nx * 12, b.y - ny * 12);
      ctx.lineTo(b.x + nx * 12, b.y + ny * 12);
      ctx.stroke();
    }
    const plate = (x, y, tall) => {
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#14181c';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.roundRect(x - 9, y - tall / 2, 18, tall, 9);
      ctx.fill();
      ctx.stroke();
    };
    const all = scene.strands.length * TRANSIT.rope + 12;
    plate(scene.root.x, scene.root.y, all);
    for (const node of scene.nodes) if (node.kind !== 'silent') plate(node.at.x, node.at.y, node.rivals.length * TRANSIT.rope + 7);
  },
};

// ---------------------------------------------------------------- ink

const INK = {
  up: true,
  rope: 8,
  lines: 'curve',
  danger: '#a5281c',
  ground(ctx, w, h) {
    ctx.fillStyle = '#efece1';
    ctx.fillRect(0, 0, w, h);
    const rnd = seeded('paper');
    for (let i = 0; i < 1500; i += 1) {
      ctx.fillStyle = rnd() < 0.5 ? 'rgba(120,104,76,.055)' : 'rgba(255,255,255,.22)';
      ctx.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 3, 1);
    }
    const stain = ctx.createRadialGradient(w * 0.5, h * 0.45, Math.min(w, h) * 0.35, w * 0.5, h * 0.5, Math.max(w, h) * 0.75);
    stain.addColorStop(0, 'rgba(150,128,86,0)');
    stain.addColorStop(1, 'rgba(150,128,86,.17)');
    ctx.fillStyle = stain;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(48,42,36,.55)';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(12.5, 12.5, w - 25, h - 25);
    ctx.lineWidth = 0.6;
    ctx.strokeRect(17.5, 17.5, w - 35, h - 35);
  },
  draw(ctx, scene) {
    const n = scene.strands.length;
    const ink = '#2c2723';
    const last = scene.strands[0].points.length - 1;
    const base = scene.root.y;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = ink;
    const soil = seeded('soil');
    for (let i = 0; i < 46; i += 1) {
      const x = scene.root.x + (soil() - 0.5) * (170 + n * 34);
      const y = base + 3 + soil() * 13;
      ctx.lineWidth = 0.5 + soil() * 0.7;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 7 + soil() * 20, y + (soil() - 0.5) * 2);
      ctx.stroke();
    }
    // The trunk, shaded the way an engraver would.
    const half = 12 + n * 5;
    const rise = base - scene.crotch.y;
    const side = (sign_, y) => scene.root.x + sign_ * half * (0.78 + 1.5 * Math.exp(-(base - y) / 15));
    ctx.beginPath();
    for (let y = base + 6; y >= scene.crotch.y - 4; y -= 4) ctx.lineTo(side(-1, y), y);
    for (let y = scene.crotch.y - 4; y <= base + 6; y += 4) ctx.lineTo(side(1, y), y);
    ctx.fillStyle = '#f6f3ea';
    ctx.fill();
    ctx.lineWidth = 1.7;
    ctx.stroke();
    for (let i = 0; i < 34; i += 1) {
      const y = scene.crotch.y + soil() * rise;
      const x = scene.root.x + half * (1 - soil() ** 2 * 1.5) * 0.76;
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x - 3, y + 8, x - 1, y + 13 + soil() * 12);
      ctx.stroke();
    }
    scene.strands.forEach((strand, k) => {
      const rnd = seeded(`ink ${strand.id}`);
      const wob = Array.from({ length: last + 1 }, () => rnd() - 0.5);
      const points = strand.points.map((p, i) => {
        const up = clamp((base - p.y) / Math.max(70, base - scene.crotch.y + 40));
        const flare = Math.exp(-up * 8) * (k - (n - 1) / 2) * 12;
        return { x: p.x + flare + Math.sin(i * 0.11 + k * 1.7) * 4 * smooth(clamp((i / last - 0.15) * 2)), y: p.y };
      });
      const norms = normals(points);
      const width = (i) => (10.5 * (1 - 0.78 * smooth(i / last)) + Math.exp(-i / 5) * 6) / 2;
      const cut = strand.out > 0 ? breakIndex(strand) : last;
      const end = Math.max(4, Math.round(last - (last - cut) * strand.out));
      const tint = mix(strand.color, '#3a3126', 0.18);
      if (end < last) {
        ctx.setLineDash([2, 7]);
        ctx.strokeStyle = fade(ink, 0.42);
        ctx.lineWidth = 1.1;
        trace(ctx, points, end);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ribbon(ctx, points, norms, width, 0, end);
      ctx.fillStyle = '#f6f3ea';
      ctx.fill();
      ctx.fillStyle = fade(tint, (0.34 + strand.pick * 0.5) * (1 - strand.out * 0.75));
      ctx.fill();
      for (const side of [1, -1]) {
        ctx.beginPath();
        for (let i = 0; i <= end; i += 1) ctx.lineTo(points[i].x + norms[i].x * (width(i) * side + wob[i] * 0.9), points[i].y + norms[i].y * (width(i) * side + wob[i] * 0.9));
        ctx.strokeStyle = ink;
        ctx.lineWidth = side > 0 ? 1.7 : 1.05;
        ctx.stroke();
      }
      ctx.lineWidth = 0.65;
      ctx.strokeStyle = fade(ink, 0.7);
      for (let i = 2; i < end; i += 2) {
        const w = width(i);
        if (w < 1.6) break;
        ctx.beginPath();
        ctx.moveTo(points[i].x + norms[i].x * w, points[i].y + norms[i].y * w);
        ctx.lineTo(points[i].x + norms[i].x * w * (0.1 + rnd() * 0.4), points[i].y + norms[i].y * w * 0.2 - 3);
        ctx.stroke();
      }
      if (end < last) {
        // A clean cut, as a gardener would leave it.
        ctx.save();
        ctx.translate(points[end].x, points[end].y);
        ctx.rotate(Math.atan2(norms[end].y, norms[end].x) - 0.35);
        ctx.beginPath();
        ctx.ellipse(0, 0, width(end) + 3, 3, 0, 0, TAU);
        ctx.fillStyle = '#f6f3ea';
        ctx.fill();
        ctx.strokeStyle = ink;
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(0, 0, width(end) - 0.5, 1.3, 0, 0, TAU);
        ctx.stroke();
        ctx.restore();
      }
      const from = strand.graft ? strand.graft.at : Math.max(0.3, strand.fork + 0.12);
      if (strand.graft) tie(ctx, points, norms, (i) => width(i) * 2, Math.round((strand.graft.at - 0.05) * last), '#b98f4e', '#3a3126');
      for (let i = 0; i < 60; i += 1) {
        const crown = i > 34;
        const s = crown ? 0.88 + rnd() * 0.12 : from + (1 - from) * rnd();
        const at = Math.round(s * last);
        // Three in four grow on the side without words.
        const free = Math.sign(norms[at].x) === (strand.side === 'left' ? 1 : -1) ? 1 : -1;
        const side = crown || i % 4 ? (crown ? (i % 2 ? 1 : -1) : free) : -free;
        const size = (13 + rnd() * 9) * (scene.tiny ? 0.72 : 1);
        const bend = (rnd() - 0.5) * 1.1;
        const lag = rnd();
        const covers = side !== free && scene.nodes.some((node) => node.rivals.includes(strand.id) && Math.abs(node.at.y - points[at].y) < 30);
        const grown = smooth(clamp(strand.leaf * 1.7 - lag * 0.7)) * (at > end || covers ? 0 : 1);
        if (grown < 0.05) continue;
        ctx.save();
        ctx.translate(points[at].x + norms[at].x * side * width(at), points[at].y + norms[at].y * side * width(at));
        ctx.rotate(Math.atan2(norms[at].y * side, norms[at].x * side) - 0.7 * side + bend);
        leafShape(ctx, size * grown);
        ctx.fillStyle = '#f6f3ea';
        ctx.fill();
        ctx.fillStyle = fade(strand.graft ? mix(tinted(strand, s, i), '#3a3126', 0.18) : tint, 0.1 + (0.22 + lag * 0.18) * (1 - strand.pick) * (1 - strand.settled * 0.75) + strand.pick * (0.55 + lag * 0.4));
        ctx.fill();
        ctx.strokeStyle = ink;
        ctx.lineWidth = 0.95;
        ctx.stroke();
        ctx.lineWidth = 0.55;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(size * grown * 1.1, 0);
        for (let v = 1; v < 4; v += 1) {
          ctx.moveTo(size * grown * 0.26 * v, 0);
          ctx.lineTo(size * grown * (0.26 * v + 0.15), -size * grown * 0.14);
          ctx.moveTo(size * grown * 0.26 * v, 0);
          ctx.lineTo(size * grown * (0.26 * v + 0.15), size * grown * 0.14);
        }
        ctx.stroke();
        if (strand.pick > 0.05 && i % 3 === 0) {
          ctx.translate(size * 1.1, 0);
          flower(ctx, 8.5 * strand.pick, '#d9576a', '#f0bf4a');
          ctx.lineWidth = 0.8;
          for (let q = 0; q < 5; q += 1) {
            const a = (q / 5) * TAU;
            ctx.beginPath();
            ctx.ellipse(Math.cos(a) * 5.3 * strand.pick, Math.sin(a) * 5.3 * strand.pick, 4.8 * strand.pick, 3.4 * strand.pick, a, 0, TAU);
            ctx.stroke();
          }
        }
        ctx.restore();
      }
    });
  },
};

export const LOOKS = { tree: TREE, space: SPACE, transit: TRANSIT, ink: INK };

// The moment an attack lands: a crack running up from the ground.
export function drawStrike(ctx, look, scene, target, age) {
  if (age > 1.5) return;
  const rnd = seeded(`${target.x}${target.y}`);
  const from = look.up ? { x: target.x + (rnd() - 0.5) * 220, y: scene.H } : { x: target.x - 60 + rnd() * 120, y: scene.H };
  const reach = clamp(age / 0.35);
  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  for (let i = 1; i <= 12; i += 1) {
    const s = Math.min(i / 12, reach);
    const jag = i === 12 ? 0 : (rnd() - 0.5) * 34;
    ctx.lineTo(from.x + (target.x - from.x) * s + jag, from.y + (target.y - from.y) * s);
    if (i / 12 > reach) break;
  }
  ctx.lineJoin = 'miter';
  for (const [w, a] of [[9, 0.22], [2.4, 1]]) {
    ctx.strokeStyle = fade(look.danger, a * (1 - clamp((age - 0.7) / 0.8)));
    ctx.lineWidth = w;
    ctx.stroke();
  }
}
