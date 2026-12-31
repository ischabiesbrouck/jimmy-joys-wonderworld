/**
 * Inline SVG icons (stroke-based, 24×24). Inline so the game needs no
 * network or icon font, and so icons inherit `currentColor` for contrast themes.
 */
const PATHS = {
  pause: '<rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/>',
  play: '<path d="M8 5l11 7-11 7z"/>',
  jump: '<path d="M12 20V5M5 11l7-7 7 7"/>',
  run: '<path d="M5 6l6 6-6 6M13 6l6 6-6 6"/>',
  move:
    '<path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3"/>',
  look: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  zoom: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-5-5M8 11h6M11 8v6"/>',
  hand:
    '<path d="M8 13V6a1.5 1.5 0 0 1 3 0v6M11 11V4.5a1.5 1.5 0 0 1 3 0V12M14 11V6a1.5 1.5 0 0 1 3 0v8a6 6 0 0 1-6 6h-.5a6 6 0 0 1-5.2-3L3.6 14a1.5 1.5 0 0 1 2.6-1.5L8 15"/>',
  help: '<circle cx="12" cy="12" r="10"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17.5h.01"/>',
  picture: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 16l5-5 4 4 3-3 6 6"/><circle cx="16" cy="9" r="1.5"/>',
  sun: '<circle cx="12" cy="12" r="4.5"/><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"/>',
  moon: '<path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z"/>',
  cloud: '<path d="M7 18h10.5a4 4 0 0 0 .5-8 6 6 0 0 0-11.4 1.6A3.3 3.3 0 0 0 7 18z"/>',
  rain: '<path d="M7 14h10.5a4 4 0 0 0 .5-8 6 6 0 0 0-11.4 1.6A3.3 3.3 0 0 0 7 14zM8 17l-1 3M12 17l-1 3M16 17l-1 3"/>',
  hail: '<path d="M7 14h10.5a4 4 0 0 0 .5-8 6 6 0 0 0-11.4 1.6A3.3 3.3 0 0 0 7 14z"/><circle cx="8" cy="18" r="1"/><circle cx="12" cy="20.5" r="1"/><circle cx="16" cy="18" r="1"/>',
  fog: '<path d="M4 8h16M3 12h18M5 16h14M8 20h8"/>',
  snow: '<path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9M9.5 4.5 12 7l2.5-2.5M9.5 19.5 12 17l2.5 2.5"/>',
  sled: '<path d="M21 17.5H8a5 5 0 0 1-5-5V9a1.8 1.8 0 0 1 3.4-.8M6.5 11.5H20M9.5 11.5v6M17 11.5v6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  car: '<path d="M4 15l1.6-4.6A2 2 0 0 1 7.5 9h9a2 2 0 0 1 1.9 1.4L20 15v3h-2.5M6.5 18H4v-3h16M8.5 18h7"/><circle cx="7.5" cy="18" r="1.6"/><circle cx="16.5" cy="18" r="1.6"/>',
  glider: '<path d="M3 9c3-4 15-4 18 0M3 9l9 9 9-9M8 7.5 12 18l4-10.5"/><circle cx="12" cy="19.5" r="1.3"/>',
  door: '<path d="M6 21V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17M3 21h18"/><circle cx="14.5" cy="12.5" r="1"/>',
  school: '<path d="M3 10l9-6 9 6-9 6zM7 12.5V17c3 2 7 2 10 0v-4.5M21 10v6"/>',
  museum: '<path d="M3 9l9-5 9 5M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18"/>',
  fire: '<path d="M12 3c1 3 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3.5 2-4.5.3 1.6 1 2.5 2 2.5 0-3-.5-5 1-8z"/>',
  train: '<rect x="5" y="3" width="14" height="14" rx="3"/><path d="M5 11h14M8 21l2-4M16 21l-2-4"/><circle cx="9" cy="14" r="1"/><circle cx="15" cy="14" r="1"/>',
  plane: '<path d="M21 15.5v-2L13 9V4a1.5 1.5 0 0 0-3 0v5l-8 4.5v2l8-2.5V18l-2 1.5V21l3.5-1 3.5 1v-1.5L13 18v-5z"/>',
  shop: '<path d="M4 9l1.5-5h13L20 9M4 9h16v11H4zM4 9c0 2 4 2 4 0 0 2 4 2 4 0 0 2 4 2 4 0 0 2 4 2 4 0M10 20v-5h4v5"/>',
  map: '<path d="M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15M15 6v15"/>',
  pin: '<path d="M12 22s7-7.2 7-12a7 7 0 1 0-14 0c0 4.8 7 12 7 12z"/><circle cx="12" cy="10" r="2.5"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  briefcase: '<rect x="3" y="7.5" width="18" height="12.5" rx="2"/><path d="M8.5 7.5V5.500a1.500 1.500 0 0 1 1.500-1.500h4a1.500 1.500 0 0 1 1.500 1.500v2M3 12.500c5.500 2.700 12.500 2.700 18 0M12 13v2.500"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  home: '<path d="M3 11l9-7 9 7M5 9.5V20h5v-6h4v6h5V9.5"/>',
  book: '<path d="M4 5c3-1.5 5.5-1.5 8 0v15c-2.5-1.5-5-1.5-8 0zM20 5c-3-1.5-5.5-1.5-8 0v15c2.5-1.5 5-1.5 8 0z"/>',
  coaster: '<path d="M2 18c3 0 4-9 7-9s3 6 6 6 3-8 7-8M2 21h20M6 21v-5M11 21v-9M16 21v-5M20 21V9"/>',
  smile: '<circle cx="12" cy="12" r="9.5"/><path d="M8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="M15.8 8.2l-2.3 5.3-5.3 2.3 2.3-5.3z"/>',
  backpack: '<path d="M6 21V10a6 6 0 0 1 12 0v11zM9.5 4.6V3h5v1.6M9 21v-5.5h6V21M9.5 11h5"/>',
  phone: '<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.3h2"/>',
  call: '<path d="M6.5 3.5h3l1.5 4.5-2 1.5a12 12 0 0 0 5.5 5.5l1.5-2 4.5 1.5v3a2 2 0 0 1-2.2 2A17 17 0 0 1 4.5 5.7a2 2 0 0 1 2-2.2z"/>',
  hangUp: '<path transform="rotate(135 12 12)" d="M6.5 3.5h3l1.5 4.5-2 1.5a12 12 0 0 0 5.5 5.5l1.5-2 4.5 1.5v3a2 2 0 0 1-2.2 2A17 17 0 0 1 4.5 5.7a2 2 0 0 1 2-2.2z"/>',
  wave: '<path d="M8 13V6a1.5 1.5 0 0 1 3 0v6M11 11V4.5a1.5 1.5 0 0 1 3 0V12M14 11V6a1.5 1.5 0 0 1 3 0v8a6 6 0 0 1-6 6h-.5a6 6 0 0 1-5.2-3L3.6 14a1.5 1.5 0 0 1 2.6-1.5L8 15M19.5 3a7 7 0 0 1 2 4.5M5 3a6 6 0 0 0-2 4"/>',
  dance: '<circle cx="13" cy="4" r="1.8"/><path d="M12.5 8.5L11 14l4 3-1 4.5M11 14l-3 3.5L5 16M12.5 8.5l4.5 2 3-3.5M12.5 8.5L8.5 10 6 6.5"/>',
  jetpack: '<path d="M12 2.5c3 2.5 4 5.5 4 8.5v5H8v-5c0-3 1-6 4-8.5zM8 11l-3 4v3.5L8 16M16 11l3 4v3.5L16 16M10 19v2.5M14 19v2.5"/><circle cx="12" cy="10" r="1.4"/>',
  more: '<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3.6"/>',
  web: '<path d="M12 2.5v19M3.8 7.2l16.4 9.6M3.8 16.8l16.4-9.6M12 4.8q2.4 2.6 6.2 3.6-1.2 3.6 0 7.2-3.8 1-6.2 3.6-2.4-2.6-6.2-3.6 1.2-3.6 0-7.2 3.8-1 6.2-3.6z"/>',
  star: '<path d="M12 3l2.7 5.8 6.3.8-4.6 4.4 1.2 6.3-5.6-3.1-5.6 3.1 1.2-6.3L3 9.6l6.3-.8z"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M10.2 3h3.6l.6 2.6 1.9 1.1 2.6-.8 1.8 3.1-2 1.9v2.2l2 1.9-1.8 3.1-2.6-.8-1.9 1.1-.6 2.6h-3.6l-.6-2.6-1.9-1.1-2.6.8L3.300 15l2-1.900v-2.200l-2-1.900 1.800-3.100 2.600.800 1.900-1.100z"/>',
  gamepad: '<path d="M7.500 7h9a5 5 0 0 1 4.900 4.200l.9 4.600a2.500 2.500 0 0 1-4.500 1.900L16 15.500H8l-1.800 2.200a2.500 2.500 0 0 1-4.500-1.900l.9-4.600A5 5 0 0 1 7.500 7zM8.500 9.500v3.500M6.750 11.250h3.500M15 10h.01M17.500 12.500h.01"/>',
  expand: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  volume: '<path d="M5 20v-5M10 20v-8M15 20V9M20 20V5"/>',
  left: '<path d="M15 4l-8 8 8 8"/>',
  right: '<path d="M9 4l8 8-8 8"/>',
  up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  coin: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5.2"/>',
  keyboard: '<rect x="2.5" y="6" width="19" height="12.5" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M8 14.5h8"/>',
  roll: '<path d="M20 12a8 8 0 1 1-2.5-5.8M18 2.5v4h-4"/>',
  sound: '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11"/>',
  soundOff: '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM16 9.5l5 5M21 9.5l-5 5"/>',
  music: '<path d="M9 18V5.5l10-2V16"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  people: '<circle cx="8.5" cy="8" r="3.5"/><path d="M2 20v-1.5a6.5 6.5 0 0 1 13 0V20M15 4.8a3.5 3.5 0 0 1 0 6.4M17.5 13.4A6.5 6.5 0 0 1 22 18.8V20"/>',
  back: '<path d="M20 12H4M10 6l-6 6 6 6"/>',
  camera: '<path d="M3 8h4l2-3h6l2 3h4v11.5H3z"/><circle cx="12" cy="13" r="3.5"/>',
  bell: '<path d="M6 16.5h12l-1.4-2.4V10a4.6 4.6 0 0 0-9.2 0v4.1zM10 19.5a2.1 2.1 0 0 0 4 0M12 5.4V3.8"/>',
  seat: '<path d="M7 3v10h9M7 13v4h10v-4M8.5 17v4M15.5 17v4"/>',
  sad: '<circle cx="12" cy="12" r="10"/><path d="M8 16s1.5-2 4-2 4 2 4 2M9 9h.01M15 9h.01"/>',
} as const;

export type IconName = keyof typeof PATHS;

export function icon(name: IconName, className = 'icon'): string {
  return (
    `<svg class="${className}" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" ` +
    `stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${PATHS[name]}</svg>`
  );
}
