import type { AudioEngine } from '../audio/AudioEngine';
import { type ControlKey, Controls, LOOK_STEPS, SIZE_STEPS } from '../core/Controls';
import type { Engine } from '../core/Engine';
import type { StringKey } from '../core/I18n';
import { QUALITIES } from '../render/Graphics';
import { el } from './dom';
import { meter, toggle } from './Meter';

type Switch = { [K in ControlKey]: Controls['choices'][K] extends boolean ? K : never }[ControlKey];

/**
 * Every setting there is, in groups: sound, picture, controls and (on a touch
 * screen) the buttons. The menu and the phone in the game show the same rows.
 * Returns a function that brings the rows up to date.
 */
export function settingsRows(parent: HTMLElement, engine: Engine, audio: AudioEngine): () => void {
  const t = engine.i18n.t.bind(engine.i18n);
  const { controls } = engine.input;
  const shows: Array<() => void> = [];
  const group = (title: StringKey): void => void (el('h3', 'menu__group', parent).textContent = t(title));
  const save = (): void => void engine.save.saveAll();
  const flip = (name: Parameters<typeof toggle>[1]['icon'], label: StringKey, get: () => boolean, set: (on: boolean) => void): void => {
    const row = toggle(parent, { icon: name, label: t(label), set });
    shows.push(() => row.show(get()));
  };
  const choice = (name: Parameters<typeof toggle>[1]['icon'], label: StringKey, key: Switch): void =>
    flip(name, label, () => controls.choices[key], (on) => {
      controls.set(key, on);
      save();
    });

  group('setSound');
  flip('sound', 'sound', () => audio.sound, (on) => {
    audio.setSound(on);
    save();
  });
  flip('music', 'music', () => audio.music, (on) => {
    audio.setMusic(on);
    save();
  });
  const volume = meter(parent, { icon: 'volume', label: t('volume'), steps: 10, set: (v) => {
    audio.setLevel(v / 10);
    save();
  } });
  shows.push(() => volume.show(Math.round(audio.level * 10)));

  group('setPicture');
  const picture = meter(parent, {
    icon: 'picture', label: t('graphics'), names: QUALITIES.map((q) => t(`quality_${q}` as StringKey)), steps: QUALITIES.length,
    set: (i) => engine.graphics.setQuality(QUALITIES[i] ?? 'medium', true),
  });
  shows.push(() => picture.show(QUALITIES.indexOf(engine.graphics.quality)));
  const full = document.documentElement;
  if (typeof full.requestFullscreen === 'function' && document.fullscreenEnabled) {
    flip('expand', 'fullscreen', () => document.fullscreenElement !== null, (on) => {
      void (on ? full.requestFullscreen() : document.exitFullscreen()).catch(() => undefined);
    });
  }

  group('setControls');
  const look = meter(parent, {
    icon: 'look', label: t('setLook'), names: Array.from({ length: LOOK_STEPS }, (_, i) => t(`setLook${i}` as StringKey)), steps: LOOK_STEPS,
    set: (i) => {
      controls.set('look', i);
      save();
    },
  });
  shows.push(() => look.show(controls.choices.look));
  choice('camera', 'setFollow', 'follow');
  choice('move', 'setInvert', 'invert');

  if (engine.input.device === 'touch' || matchMedia('(any-pointer: coarse)').matches) {
    group('setTouch');
    const size = meter(parent, {
      icon: 'expand', label: t('setSize'), names: Array.from({ length: SIZE_STEPS }, (_, i) => t(`setSize${i}` as StringKey)), steps: SIZE_STEPS,
      set: (i) => {
        controls.set('size', i);
        save();
      },
    });
    shows.push(() => size.show(controls.choices.size));
    choice('hand', 'setLefty', 'lefty');
    choice('car', 'setStick', 'stick');
    if (Controls.canBuzz) choice('phone', 'setBuzz', 'buzz');
  }

  const refresh = (): void => shows.forEach((show) => show());
  refresh();
  return refresh;
}
