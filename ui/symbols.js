// Each rival has a sign of its own, so nothing depends on colour alone.
const SIGNS = {
  minimalist: '<path d="M6 12h12"/>',
  paranoid: '<path d="M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6z"/><circle cx="12" cy="12" r="2.4"/>',
  speedrunner: '<path d="M13 3 6 13h5l-1 8 8-11h-5z"/>',
  craftsman: '<path d="M12 3c3 4 5 7 5 10l-3 4h-4l-3-4c0-3 2-6 5-10zM12 9v5M9 20.5h6"/>',
  champion: '<path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10z"/>',
  architect: '<path d="M4 20v-9a8 8 0 0 1 16 0v9M9 20v-8a3 3 0 0 1 6 0v8M2.5 20h19"/>',
  'old-timer': '<circle cx="12" cy="14" r="7"/><path d="M12 14v-4M12 14l3 1.5M10 3.5h4M12 3.5V7"/>',
  gambler: '<rect x="4.5" y="4.5" width="15" height="15" rx="3"/><path d="M9 9h.01M15 15h.01M12 12h.01M15 9h.01M9 15h.01" stroke-width="2.8"/>',
  saboteur: '<path d="M3 9c3-2 6-2 9 0 3-2 6-2 9 0 0 5-2 8-5 8-2 0-3-2-4-2s-2 2-4 2c-3 0-5-3-5-8z"/><path d="M7 11.5c1-.7 2-.7 3 0M14 11.5c1-.7 2-.7 3 0"/>',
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

export function sign(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'sign');
  // Only fixed drawings from the table above are ever parsed as markup.
  if (Object.hasOwn(SIGNS, name)) svg.innerHTML = SIGNS[name];
  else svg.innerHTML = '<circle cx="12" cy="12" r="7"/>';
  return svg;
}
