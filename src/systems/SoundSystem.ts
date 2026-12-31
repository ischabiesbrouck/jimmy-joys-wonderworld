import * as THREE from 'three';
import { AudioEngine } from '../audio/AudioEngine';
import { Music } from '../audio/Music';
import { Sfx } from '../audio/Sfx';
import { Voices } from '../audio/Voices';
import type { Engine, GameSystem } from '../core/Engine';
import type { StringKey } from '../core/I18n';
import type { SaveProvider } from '../core/SaveSystem';
import type { Player } from '../entities/Player';
import { el } from '../ui/dom';
import { icon, type IconName } from '../ui/icons';
import { meter } from '../ui/Meter';
import type { WorldGenerator } from '../world/WorldGenerator';
import type { AirTraffic } from './AirTraffic';
import type { Atmosphere } from './Atmosphere';
import type { Birds } from './Birds';
import type { Emergencies } from './Emergencies';
import { EmergencySounds } from './sound/EmergencySounds';
import { CabinSound } from './sound/CabinSound';
import type { Pedestrians } from './Pedestrians';
import { PlayerSounds } from './sound/PlayerSounds';
import { WorldSounds } from './sound/WorldSounds';
import type { Traffic } from './Traffic';

export interface SoundSources {
  world: WorldGenerator;
  player: Player;
  atmosphere: Atmosphere;
  traffic: Traffic;
  pedestrians: Pedestrians;
  birds: Birds;
  air: AirTraffic;
  emergencies: Emergencies;
}

/**
 * Sound for the whole game: owns the audio engine, the explorer's and the
 * world's sounds, voices and the music; plays interface sounds (button
 * clicks, notifications, jingles for presents and new places, the map and
 * backpack opening, the loading whoosh); muffles the world while a menu is
 * open; and keeps the sound/music settings (pause menu toggles, V to mute).
 */
export class SoundSystem implements GameSystem {
  readonly audio = new AudioEngine();
  readonly sfx = new Sfx(this.audio);
  readonly voices = new Voices(this.audio);
  private readonly music = new Music(this.audio);
  private readonly engine: Engine;
  private readonly src: SoundSources;
  private readonly playerSounds: PlayerSounds;
  private readonly worldSounds: WorldSounds;
  private readonly emergencySounds: EmergencySounds;
  private readonly cabin = new CabinSound(this.audio);
  private readonly offs: Array<() => void>;
  private readonly forward = new THREE.Vector3();
  private inside = false;
  private soundButton: HTMLButtonElement | null = null;
  private musicButton: HTMLButtonElement | null = null;
  private volume: { show(value: number): void } | null = null;
  private quietUntil = 0;

  constructor(engine: Engine, src: SoundSources) {
    this.engine = engine;
    this.src = src;
    this.playerSounds = new PlayerSounds(engine, this.audio, src.world, src.player, this.sfx, this.voices);
    this.worldSounds = new WorldSounds(engine, this.audio, src.world, src.player, src.atmosphere, src.traffic, src.pedestrians, src.birds, src.air, this.sfx, this.voices);
    this.emergencySounds = new EmergencySounds(engine, this.audio, this.sfx, src.emergencies);
    const ev = engine.events;
    // A click for every on-screen button.
    const onClick = (e: Event): void => {
      if ((e.target as HTMLElement | null)?.closest('button')) this.sfx.click();
    };
    engine.uiRoot.addEventListener('click', onClick);
    this.offs = [
      () => engine.uiRoot.removeEventListener('click', onClick),
      ev.on('ui:move', () => this.sfx.tick()),
      ev.on('ui:toast', ({ text }) => {
        if (performance.now() > this.quietUntil && text !== 'gotItem' && text !== 'discovered' && text !== 'yum') this.sfx.pop();
      }),
      ev.on('map:discovered', () => this.jingle('discover')),
      ev.on('player:dance', () => this.sfx.danceTune()),
      ev.on('pet:sound', (at) => (at.kind === 'dog' ? this.voices.bark(at, at.size) : this.sfx.meow(at))),
      ev.on('quest:done', () => this.jingle('discover')),
      ev.on('hero:web', ({ on }) => {
        if (on) this.sfx.webShot();
      }),
      ev.on('hero:trick', ({ points }) => this.sfx.trickWhoosh(points)),
      ev.on('hero:land', ({ points }) => {
        if (points > 0) this.jingle(points >= 500 ? 'discover' : 'yum');
      }),
      ev.on('hero:rescue', () => this.jingle('gift')),
      ev.on('secret:found', () => this.jingle('discover')),
      ev.on('garage:clink', (at) => this.sfx.clink(at)),
      ev.on('vehicle:door', (at) => this.sfx.carDoor(at)),
      ev.on('money:coin', ({ value }) => this.sfx.coin(value > 1)),
      ev.on('money:changed', ({ delta, reason }) => {
        if (delta < 0) this.sfx.till();
        else if (delta > 0 && reason !== 'moneyFound') this.jingle('gift');
      }),
      ev.on('flight:sound',({ on, thrust, rumble }) => this.cabin.set(on, thrust, rumble)),
      ev.on('flight:chime', () => this.cabin.chime()),
      ev.on('city:compactor', (at) => {
        this.sfx.thud(at);
        this.sfx.clink(at);
      }),
      ev.on('portal:travel', (at) => {
        this.sfx.whoosh(at);
        this.jingle('discover');
      }),
      // (Ordinary doors already sound when the room changes; a revolving door adds a swoosh.)
      ev.on('play:sound', ({ kind, note }) => this.sfx.play(kind, note)),
      ev.on('bell:ring', (at) => this.sfx.churchBell(at)),
      ev.on('street:sound', ({ kind, turn, ...at }) => (kind === 'band' ? this.sfx.band(at, turn) : this.sfx.beat(at, turn))),
      ev.on('church:service', ({ on }) => (this.music.resting = on)),
      ev.on('church:sound', ({ kind, turn }) => (kind === 'organ' ? this.sfx.organ(turn ?? 0) : kind === 'chant' ? this.sfx.chant(turn ?? 0) : this.sfx.altarBell())),
      ev.on('building:door', ({ revolving }) => {
        if (revolving) this.sfx.whoosh();
      }),
      ev.on('vehicle:repaired', () => this.jingle('yum')),
      ev.on('phone:open', ({ open }) => this.sfx.phoneBeep(open)),
      ev.on('phone:beep', () => this.sfx.phoneBeep(true)),
      ev.on('phone:ring', () => this.sfx.phoneRing()),
      ev.on('phone:say', ({ text }) => this.voices.speak(this.engine.camera.position, false, text, 31)),
      ev.on('car:delivered', ({ x, y, z }) => {
        this.sfx.thud({ x, y, z });
        this.sfx.horn({ x, y, z }, 'car');
        this.jingle('gift');
      }),
      ev.on('item:used', ({ action }) => {
        if (action === 'gift') this.jingle('gift');
        else if (action === 'eat') {
          this.sfx.eat();
          this.quietUntil = performance.now() + 500;
        } else if (action === 'drink') this.sfx.drink();
        else if (action === 'throw') this.sfx.whoosh(src.world.focusPosition);
      }),
      ev.on('npc:gift', () => this.jingle('gift')),
      ev.on('backpack:open', ({ open }) => this.sfx.paper(open)),
      ev.on('interior:changed', ({ inside }) => (this.inside = inside)),
      ev.on('state:changed', ({ from, to }) => {
        if (to === 'loading') this.sfx.whoosh();
        if (to === 'map' || from === 'map') this.sfx.paper(to === 'map');
      }),
    ];
  }

  saveProvider(): SaveProvider {
    return {
      collect: () => ({ sound: this.audio.sound, music: this.audio.music, level: this.audio.level }),
      apply: (data) => {
        const d = data as { sound?: unknown; music?: unknown; level?: unknown } | null;
        if (typeof d?.sound === 'boolean') this.audio.setSound(d.sound);
        if (typeof d?.music === 'boolean') this.audio.setMusic(d.music);
        if (typeof d?.level === 'number' && Number.isFinite(d.level)) this.audio.setLevel(d.level);
        this.refreshButtons();
      },
    };
  }

  /** Add sound, music and the volume to the settings in the menu. */
  addToggles(container: HTMLElement): void {
    const row = (name: IconName, label: StringKey, flip: () => void): HTMLButtonElement => {
      const b = el('button', 'settings__row', container);
      b.type = 'button';
      b.dataset.stop = '';
      b.setAttribute('role', 'switch');
      const text = el('span', 'settings__label', b);
      text.innerHTML = icon(name);
      text.append(this.engine.i18n.t(label));
      el('span', 'switch', b);
      b.addEventListener('click', () => {
        flip();
        this.refreshButtons();
      });
      return b;
    };
    this.soundButton = row('sound', 'sound', () => this.audio.setSound(!this.audio.sound));
    this.musicButton = row('music', 'music', () => this.audio.setMusic(!this.audio.music));
    this.volume = meter(container, { icon: 'volume', label: this.engine.i18n.t('volume'), steps: 10, set: (v) => this.audio.setLevel(v / 10) });
    this.refreshButtons();
  }

  update(dt: number): void {
    const input = this.engine.input.snapshot;
    if (input.mutePressed) {
      this.audio.setSound(!this.audio.sound);
      this.refreshButtons();
      this.engine.events.emit('ui:toast', { icon: this.audio.sound ? 'sound' : 'soundOff', text: this.audio.sound ? 'soundOn' : 'soundOff' });
    }
    // The listener is the camera.
    this.engine.camera.getWorldDirection(this.forward);
    this.audio.updateListener(this.engine.camera, this.forward);
    // Menus soften the world (UI and music stay clear).
    const playing = this.engine.states.is('playing');
    this.audio.setMuffled(playing ? 0 : 0.75);
    // Music follows the moment.
    const p = this.src.player;
    this.music.setMood(this.inside ? 'inside' : p.isGliding || p.isJetFlying ? 'flying' :this.src.atmosphere.night > 0.6 ? 'night' : 'day');
    this.music.update();
    if (dt <= 0) return;
    this.playerSounds.update(dt);
    this.worldSounds.update(dt);
    this.emergencySounds.update(dt);
  }

  dispose(): void {
    this.offs.forEach((off) => off());
    this.playerSounds.dispose();
    this.worldSounds.dispose();
    this.emergencySounds.dispose();
    this.cabin.dispose();
    void this.audio.ctx?.close();
  }

  private jingle(kind: 'gift' | 'discover' | 'yum'): void {
    this.sfx.jingle(kind);
    this.quietUntil = performance.now() + 400;
  }

  private refreshButtons(): void {
    this.soundButton?.setAttribute('aria-checked', String(this.audio.sound));
    this.musicButton?.setAttribute('aria-checked', String(this.audio.music));
    this.volume?.show(Math.round(this.audio.level * 10));
  }
}
