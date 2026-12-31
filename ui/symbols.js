// What people can pick from for a rival of their own. Always one of these, never
// a drawing that came with a pack.
const CHOICES = {
  coin: '<circle cx="12" cy="12" r="8.5"/><path d="M15 9.5a4 4 0 1 0 0 5M12 6.5v11"/>',
  compass: '<circle cx="12" cy="12" r="8.5"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>',
  key: '<circle cx="8" cy="8" r="4"/><path d="m11 11 8.5 8.5M16.5 16.5l2.5-2.5M13.5 13.5l2-2"/>',
  lens: '<circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5.5 5.5"/>',
  anchor: '<circle cx="12" cy="5" r="2"/><path d="M12 7v13M8 10.5h8M4.5 13c.5 4.5 3.5 7 7.5 7s7-2.5 7.5-7"/>',
  leaf: '<path d="M6.5 18C4 10 9 4.5 20 4c0 11-5.5 16-13.5 14zM4.5 20.5c2-5 5-8 9-10"/>',
  flame: '<path d="M12 3c1 4 6 6 6 11a6 6 0 0 1-12 0c0-2.5 1.5-4 2.5-5.5.5 1.5 1.2 2.2 2 2.5C10.5 8 11 5.5 12 3z"/>',
  drop: '<path d="M12 3.5c3.5 4.5 6 7.5 6 11a6 6 0 0 1-12 0c0-3.5 2.5-6.5 6-11z"/>',
  cloud: '<path d="M7 18.5a4 4 0 0 1-.5-8 5.5 5.5 0 0 1 10.7-1 4.5 4.5 0 0 1-.2 9z"/>',
  moon: '<path d="M19.5 14.5a8 8 0 0 1-10-10 8 8 0 1 0 10 10z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/>',
  mountain: '<path d="M2.5 19 9 7l4 7 2.5-4 6 9z"/>',
  book: '<path d="M12 6.5C10 5 7 4.5 3.5 5v13c3.5-.5 6.5 0 8.5 1.5 2-1.5 5-2 8.5-1.5V5C17 4.5 14 5 12 6.5zM12 6.5v13"/>',
  feather: '<path d="M4 20 15 9M7 17c-1-6 4-13 13-13 0 9-6 14-13 13zM10.5 13.5H15"/>',
  hammer: '<path d="m4 20 8.5-8.5M9 8l4.5-4.5c3 0 6 2 7 5l-3 .5-4 4z"/>',
  gear: '<circle cx="12" cy="12" r="2.5"/><circle cx="12" cy="12" r="6"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.2 2.2M16.2 16.2l2.2 2.2M5.6 18.4l2.2-2.2M16.2 7.8l2.2-2.2"/>',
  bell: '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15zM10 20.5h4M12 5V3"/>',
  lantern: '<path d="M8 8h8l1.5 10h-11zM9.5 8V6a2.5 2.5 0 0 1 5 0v2M6 20.5h12M12 11.5V15"/>',
  teapot: '<path d="M7 10h10c1 6-1 9-5 9s-6-3-5-9zM17 11.5c3-1 4 .5 3.5 2s-2 2.5-4 2.5M7 13c-2 0-2.5-2.5-4.5-3M9.5 10c0-2 5-2 5 0M12 8.5V7"/>',
  umbrella: '<path d="M3.5 12.5a8.5 8.5 0 0 1 17 0zM12 4V2.5M12 12.5V18a2 2 0 0 0 4 0"/>',
  boat: '<path d="M4 16h16l-2.5 4h-11zM12 3v13M12 5l6 8h-6M12 7l-4.5 6H12"/>',
  crown: '<path d="M4 17 3 8l5 4 4-7 4 7 5-4-1 9zM4.5 20h15"/>',
  hourglass: '<path d="M6.5 3.5h11M6.5 20.5h11M8 3.5v3l8 11v3M16 3.5v3l-8 11v3"/>',
  shield: '<path d="M12 3.5 5 6v5.5c0 4.5 3 7.5 7 9 4-1.5 7-4.5 7-9V6z"/>',
};
export const DRAWINGS = Object.keys(CHOICES);

// Each rival has a sign of its own, so nothing depends on colour alone.
const SIGNS = {
  ...CHOICES,
  minimalist: '<path d="M6 12h12"/>',
  paranoid: '<path d="M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6z"/><circle cx="12" cy="12" r="2.4"/>',
  speedrunner: '<path d="M13 3 6 13h5l-1 8 8-11h-5z"/>',
  craftsman: '<path d="M12 3c3 4 5 7 5 10l-3 4h-4l-3-4c0-3 2-6 5-10zM12 9v5M9 20.5h6"/>',
  champion: '<path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10z"/>',
  architect: '<path d="M4 20v-9a8 8 0 0 1 16 0v9M9 20v-8a3 3 0 0 1 6 0v8M2.5 20h19"/>',
  'old-timer': '<circle cx="12" cy="14" r="7"/><path d="M12 14v-4M12 14l3 1.5M10 3.5h4M12 3.5V7"/>',
  gambler: '<rect x="4.5" y="4.5" width="15" height="15" rx="3"/><path d="M9 9h.01M15 15h.01M12 12h.01M15 9h.01M9 15h.01" stroke-width="2.8"/>',
  saboteur: '<path d="M3 9c3-2 6-2 9 0 3-2 6-2 9 0 0 5-2 8-5 8-2 0-3-2-4-2s-2 2-4 2c-3 0-5-3-5-8z"/><path d="M7 11.5c1-.7 2-.7 3 0M14 11.5c1-.7 2-.7 3 0"/>',
  hybrid: '<path d="M12 21v-7M12 14C12 9 8 9 6.5 4M12 14c0-5 4-5 5.5-10M9.5 16.5l5-1.5M9.5 19l5-1.5"/>',
  juror: '<path d="M12 4v16M7 20h10M5 7h14M5 7l-3 6h6zM19 7l-3 6h6z"/>',
  acorn: '<path d="M4.5 10.5C4.5 7 7.5 5 12 5s7.5 2 7.5 5.5zM12 5V2.5"/><path d="M6.5 10.5c0 5 2.5 7.5 5.5 10 3-2.5 5.5-5 5.5-10"/>',
  rings: '<circle cx="12" cy="12" r="9"/><circle cx="11.5" cy="12.5" r="5.5"/><circle cx="11" cy="13" r="2"/>',
  says: '<path d="M4 5h16v11H11l-5 4v-4H4z"/>',
  crack: '<path d="M13 2.5 9 9l5 3-4 4 2 5.5"/>',
  pick: '<path d="m12 3 2.7 5.7 6.3.8-4.6 4.3 1.2 6.2L12 17l-5.6 3 1.2-6.2L3 9.5l6.3-.8z"/>',
  check: '<path d="m5 13 4.5 4.5L19 7"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  again: '<path d="M4 12a8 8 0 1 1 2.5 5.8M4 19v-5h5"/>',
  skip: '<path d="m5 5 9 7-9 7zM18 5v14"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  play: '<path d="m7 4 12 8-12 8z"/>',
};

// Rivals that aren't built in use a drawing with another name than their own.
const drawnAs = new Map();
export const useDrawings = (rivals) => rivals.forEach((r) => r.sign && drawnAs.set(r.id, r.sign));

// The same drawing as text, for pages that are built ahead of time.
export const drawingOf = (name) => SIGNS[name];

export function sign(name) {
  name = drawnAs.get(name) || name;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'sign');
  // Only fixed drawings from the table above are ever parsed as markup.
  if (Object.hasOwn(SIGNS, name)) svg.innerHTML = SIGNS[name];
  else svg.innerHTML = '<circle cx="12" cy="12" r="7"/>';
  return svg;
}
