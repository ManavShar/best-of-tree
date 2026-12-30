// Keeps rivals in one race apart by colour. Distances are measured in OKLab,
// where equal steps look about equally different.
const linear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const gamma = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

export function toLab(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => linear(parseInt(hex.slice(i, i + 2), 16) / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

function toHex([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const rgb = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
  if (rgb.some((c) => c < -0.002 || c > 1.002)) return null;
  return `#${rgb.map((c) => Math.round(gamma(Math.min(1, Math.max(0, c))) * 255).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

export const distance = (a, b) => Math.hypot(...toLab(a).map((x, i) => x - toLab(b)[i]));
export const APART = 0.1;

// Bright enough for the dark looks and dark enough for the light ones.
const CHOICES = [];
for (const L of [0.7, 0.76, 0.82]) for (const c of [0.03, 0.08, 0.12, 0.15]) for (let h = 0; h < 360; h += 10) {
  const hex = toHex([L, c * Math.cos((h * Math.PI) / 180), c * Math.sin((h * Math.PI) / 180)]);
  if (hex) CHOICES.push(hex);
}
const readable = (hex) => toLab(hex)[0] >= 0.66 && toLab(hex)[0] <= 0.88;

// The closest colour to the one that was asked for that nobody else is using.
export function freeColor(wanted, taken) {
  const room = (hex) => Math.min(1, ...taken.map((t) => distance(hex, t)));
  if (wanted && readable(wanted) && room(wanted) >= APART) return wanted;
  const far = CHOICES.filter((hex) => room(hex) >= APART);
  if (!far.length) return CHOICES.reduce((best, hex) => (room(hex) > room(best) ? hex : best));
  return wanted ? far.reduce((best, hex) => (distance(hex, wanted) < distance(best, wanted) ? hex : best)) : far.reduce((best, hex) => (room(hex) > room(best) ? hex : best));
}
