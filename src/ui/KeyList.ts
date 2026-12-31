import type { I18n, StringKey } from '../core/I18n';
import type { InputDevice } from '../core/Input';
import { el } from './dom';
import { type IconName, icon } from './icons';

export interface KeyRow {
  /** Key caps; entries starting with "@" are translated via i18n. */
  keys: string[];
  icon: IconName;
  label: StringKey;
}

/** All you need for the first steps. */
const FIRST_KEYS: KeyRow[] = [
  { keys: ['W', 'A', 'S', 'D'], icon: 'move', label: 'move' },
  { keys: ['@shift'], icon: 'run', label: 'run' },
  { keys: ['@space'], icon: 'jump', label: 'jump' },
  { keys: ['E'], icon: 'door', label: 'use' },
  { keys: ['H'], icon: 'keyboard', label: 'allKeys' },
];

const KEYBOARD: KeyRow[] = [
  { keys: ['W', 'A', 'S', 'D'], icon: 'move', label: 'move' },
  { keys: ['@shift'], icon: 'run', label: 'run' },
  { keys: ['@space'], icon: 'jump', label: 'jump' },
  { keys: ['3×', '@space'], icon: 'glider', label: 'glide' },
  { keys: ['R'], icon: 'roll', label: 'roll' },
  { keys: ['E'], icon: 'door', label: 'use' },
  { keys: ['@mouse'], icon: 'look', label: 'look' },
  { keys: ['@wheel'], icon: 'zoom', label: 'zoom' },
  { keys: ['M'], icon: 'map', label: 'map' },
  { keys: ['O'], icon: 'compass', label: 'miniMap' },
  { keys: ['I'], icon: 'backpack', label: 'backpack' },
  { keys: ['F'], icon: 'phone', label: 'phone' },
  { keys: ['Q'], icon: 'wave', label: 'wave' },
  { keys: ['B'], icon: 'dance', label: 'dance' },
  { keys: ['J'], icon: 'jetpack', label: 'jetpack' },
  { keys: ['C'], icon: 'look', label: 'firstPerson' },
  { keys: ['S', 'L', 'E', 'E'], icon: 'sled', label: 'sled' },
  { keys: ['X'], icon: 'web', label: 'webSwing' },
  { keys: ['Z'], icon: 'star', label: 'webTrick' },
  { keys: ['U'], icon: 'web', label: 'webPowers' },
  { keys: ['N'], icon: 'cloud', label: 'weather' },
  { keys: ['L'], icon: 'moon', label: 'dayNight' },
  { keys: ['T'], icon: 'clock', label: 'dayCycle' },
  { keys: ['G'], icon: 'picture', label: 'graphics' },
  { keys: ['V'], icon: 'sound', label: 'mute' },
  { keys: ['H'], icon: 'close', label: 'hints' },
];

/** The controller's buttons by their usual names (the D-pad as arrows is drawn, not typed). */
const GAMEPAD: KeyRow[] = [
  { keys: ['@lStick'], icon: 'move', label: 'move' },
  { keys: ['B'], icon: 'run', label: 'run' },
  { keys: ['A'], icon: 'jump', label: 'jump' },
  { keys: ['3×', 'A'], icon: 'glider', label: 'glide' },
  { keys: ['Y'], icon: 'door', label: 'use' },
  { keys: ['X'], icon: 'jetpack', label: 'jetpack' },
  { keys: ['@rStick'], icon: 'look', label: 'look' },
  { keys: ['R3'], icon: 'map', label: 'map' },
  { keys: ['@padUp'], icon: 'backpack', label: 'backpack' },
  { keys: ['@padLeft'], icon: 'wave', label: 'wave' },
  { keys: ['@padDown'], icon: 'roll', label: 'roll' },
  { keys: ['@padRight'], icon: 'moon', label: 'dayNight' },
  { keys: ['LB', 'RB'], icon: 'zoom', label: 'zoom' },
  { keys: ['Back'], icon: 'close', label: 'hints' },
];

/** The same keys sorted by what they are for, for the menu. */
const GROUPS: ReadonlyArray<[StringKey, readonly StringKey[]]> = [
  ['keysMove', ['move', 'run', 'jump', 'glide', 'roll', 'jetpack', 'sled']],
  ['keysDo', ['use', 'wave', 'dance', 'webSwing', 'webTrick', 'webPowers']],
  ['keysLook', ['look', 'zoom', 'firstPerson', 'map', 'miniMap', 'backpack', 'phone']],
  ['keysGame', ['weather', 'dayNight', 'dayCycle', 'graphics', 'mute', 'hints']],
];

/** On a touch screen: what a finger does where (the other way round for left-handed players). */
function touchGroups(lefty: boolean): Array<{ title: StringKey; rows: KeyRow[] }> {
  const [stick, look] = lefty ? ['@touchRight', '@touchLeft'] : ['@touchLeft', '@touchRight'];
  return [
    { title: 'keysMove', rows: [
      { keys: [stick!], icon: 'move', label: 'move' },
      { keys: ['@touchFar'], icon: 'run', label: 'run' },
      { keys: ['@touchGreen'], icon: 'hand', label: 'use' },
    ] },
    { title: 'keysLook', rows: [
      { keys: [look!], icon: 'look', label: 'look' },
      { keys: ['@touchPinch'], icon: 'zoom', label: 'zoom' },
    ] },
    { title: 'touchDriving', rows: [
      { keys: ['@touchArrows'], icon: 'car', label: 'touchSteer' },
      { keys: ['@touchBrakeHold'], icon: 'back', label: 'touchReverse' },
    ] },
  ];
}

export function keyGroups(device: InputDevice, lefty = false): Array<{ title: StringKey; rows: KeyRow[] }> {
  if (device === 'touch') return touchGroups(lefty);
  const all = keyRows(device, true);
  return GROUPS.map(([title, labels]) => ({ title, rows: all.filter((r) => labels.includes(r.label)) })).filter((g) => g.rows.length > 0);
}

/** The keys for a device: all of them, or only the first few. Touch screens need none (the buttons say it all). */
export function keyRows(device: InputDevice, all: boolean): KeyRow[] {
  if (device === 'touch') return [];
  if (device === 'gamepad') return all ? GAMEPAD : [...GAMEPAD.slice(0, 3), GAMEPAD[4] as KeyRow, { keys: ['Back'], icon: 'keyboard', label: 'allKeys' }];
  return all ? KEYBOARD : FIRST_KEYS;
}

/** Fill `parent` with one line per key: the key caps, a picture and what it does. */
export function renderKeys(parent: HTMLElement, rows: readonly KeyRow[], i18n: I18n): void {
  parent.replaceChildren();
  for (const row of rows) {
    const line = el('div', 'keys__row', parent);
    const caps = el('span', 'keys__caps', line);
    for (const key of row.keys) el('kbd', '', caps).textContent = key.startsWith('@') ? i18n.t(key.slice(1) as StringKey) : key;
    const holder = el('span', 'keys__icon', line);
    holder.innerHTML = icon(row.icon);
    el('span', 'keys__label', line).textContent = i18n.t(row.label);
  }
}
