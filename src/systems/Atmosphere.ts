import * as THREE from 'three';
import { WORLD } from '../config/world';
import type { Engine, GameSystem } from '../core/Engine';
import { clamp, dampFactor, isFiniteNumber, lerp, smoothstep } from '../core/MathUtils';
import type { SaveProvider } from '../core/SaveSystem';
import { CloudDome } from '../render/CloudDome';
import { NightSky } from '../render/NightSky';
import { Precipitation } from '../render/Precipitation';
import { Rainbow } from '../render/Rainbow';
import { snowCover } from '../render/SnowCover';
import { walkY } from '../entities/npc/SidewalkNav';
import type { WorldGenerator } from '../world/WorldGenerator';
import { WEATHER_KINDS, Weather, type WeatherKind } from './Weather';

/** Real minutes for one full in-game day (slow and calm). */
const DAY_MINUTES = 30;

const FOG_DAY = new THREE.Color(0xaec8df);
const FOG_OVERCAST = new THREE.Color(0x9ba6b1);
const FOG_MIST = new THREE.Color(0xc4ccd3);
const FOG_SUNSET = new THREE.Color(0xe7a47a);
const FOG_NIGHT = new THREE.Color(0x0b1220);
const SUN_LOW = new THREE.Color(0xff9a50);
const SUN_HIGH = new THREE.Color(0xffe2bc);
const HEMI_DAY = new THREE.Color(0xdfe8f0);
const HEMI_NIGHT = new THREE.Color(0x4a5a86);

export interface FocusProvider {
  readonly renderPosition: THREE.Vector3;
}

/**
 * Time of day and weather, applied to everything that shows them: sun and
 * moon, sky, fog, clouds, stars, rain/snow, rainbow, wet streets, and
 * glowing windows and lamps at night. The day/night cycle can be paused
 * (T), and the weather changed by hand (N).
 */
export class Atmosphere implements GameSystem {
  /** 0..24 */
  hour = 10;
  cycle = true;
  readonly weather = new Weather(WORLD.seed ^ 0x3a7e);
  /** 0 = full day, 1 = full night (other systems read this, e.g. pedestrians). */
  night = 0;

  private readonly engine: Engine;
  private readonly world: WorldGenerator;
  private focus: FocusProvider | null = null;
  private readonly clouds: CloudDome;
  private readonly nightSky: NightSky;
  private readonly precipitation: Precipitation;
  private readonly rainbow: Rainbow;
  private readonly moonDir = new THREE.Vector3();
  private readonly fogColor = new THREE.Color();
  private lastEnvElevation = Number.NaN;
  private lastEnvClouds = Number.NaN;
  private sinceEnv = 0;
  private coldCheck = 0;
  private cold = 0;
  private glare = 0;
  private statusTimer = 0;
  private indoors = false;
  private readonly offInterior: () => void;

  constructor(engine: Engine, world: WorldGenerator) {
    this.engine = engine;
    this.world = world;
    this.clouds = new CloudDome(engine.scene);
    this.nightSky = new NightSky(engine.scene);
    this.precipitation = new Precipitation(engine.scene);
    this.rainbow = new Rainbow(engine.scene);
    this.offInterior = engine.events.on('interior:changed', ({ inside }) => (this.indoors = inside));
    if (import.meta.env.DEV) engine.debug.set('atmosphere', () => `${this.clock()} · ${this.weather.kind} · night ${this.night.toFixed(2)}`);
  }

  follow(focus: FocusProvider): void {
    this.focus = focus;
  }

  /** "14:05" */
  clock(): string {
    const h = Math.floor(this.hour);
    const m = Math.floor((this.hour - h) * 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  update(dt: number): void {
    const input = this.engine.input.snapshot;
    if (input.timePressed) {
      this.cycle = !this.cycle;
      this.engine.events.emit('ui:toast', { icon: this.cycle ? 'sun' : 'clock', text: this.cycle ? 'dayCycleOn' : 'dayCycleOff' });
    }
    if (input.weatherPressed) {
      const kind = this.weather.next();
      this.engine.events.emit('ui:toast', { icon: WEATHER_ICON[kind], text: WEATHER_TEXT[kind] });
    }
    if (input.dayNightPressed && dt > 0) {
      // Instant switch: jump to a bright morning or a starry evening (lights and windows follow at once).
      const toNight = this.night < 0.5;
      this.hour = toNight ? 22 : 10;
      this.sinceEnv = 99;
      this.engine.events.emit('ui:toast', { icon: toNight ? 'moon' : 'sun', text: toNight ? 'switchNight' : 'switchDay' });
    }
    if (this.cycle) this.hour = (this.hour + (dt * 24) / (DAY_MINUTES * 60)) % 24;
    this.weather.update(dt);
    this.apply(dt);

    this.statusTimer -= dt;
    if (this.statusTimer <= 0 || input.timePressed || input.weatherPressed || input.dayNightPressed) {
      this.statusTimer = 1;
      this.engine.events.emit('atmosphere:status', { clock: this.clock(), weather: this.weather.kind, night: this.night > 0.5, cycle: this.cycle, snow: this.cold > 0.5 });
    }
  }

  saveProvider(): SaveProvider {
    return {
      collect: () => ({ hour: this.hour, cycle: this.cycle, weather: this.weather.kind }),
      apply: (data) => {
        if (typeof data !== 'object' || data === null) return;
        const d = data as Record<string, unknown>;
        if (isFiniteNumber(d.hour)) this.hour = clamp(d.hour, 0, 23.99);
        if (typeof d.cycle === 'boolean') this.cycle = d.cycle;
        if (typeof d.weather === 'string' && (WEATHER_KINDS as readonly string[]).includes(d.weather)) this.weather.set(d.weather as WeatherKind);
      },
    };
  }

  dispose(): void {
    this.offInterior();
    this.clouds.dispose();
    this.nightSky.dispose();
    this.precipitation.dispose();
    this.rainbow.dispose();
  }

  private apply(dt: number): void {
    const g = this.engine.graphics;
    const camera = this.engine.camera;
    const w = this.weather.current;

    // Sun path as seen from about 50° north in late spring: it rises in the north-east around
    // 5:00, arcs through the south (highest ~52° at noon) and sets in the north-west around
    // 19:00, so there are long, readable shadows all day instead of a sun straight overhead.
    const { elevation, azimuth } = sunPosition(this.hour);
    const day = smoothstep(-4, 8, elevation);
    this.night = 1 - smoothstep(-10, 3, elevation);
    const overcast = smoothstep(0.35, 0.9, w.clouds);

    g.setSun(elevation, azimuth, false);
    const sky = g.sky.material.uniforms;
    (sky.turbidity as THREE.IUniform).value = 2.4 + overcast * 7;
    (sky.rayleigh as THREE.IUniform).value = lerp(1.5, 0.6, overcast) * (1 - this.night * 0.7);

    // Rebuild the environment lighting only when the sky has visibly changed.
    this.sinceEnv += dt;
    if (
      !(Math.abs(elevation - this.lastEnvElevation) <= 2 && Math.abs(w.clouds - this.lastEnvClouds) <= 0.08) &&
      this.sinceEnv > 1.5
    ) {
      g.rebuildEnvironment();
      this.lastEnvElevation = elevation;
      this.lastEnvClouds = w.clouds;
      this.sinceEnv = 0;
    }

    // Lights.
    g.sun.intensity = 4.1 * smoothstep(-1, 10, elevation) * (1 - 0.75 * overcast);
    g.sun.color.copy(SUN_LOW).lerp(SUN_HIGH, smoothstep(2, 25, elevation));
    g.sun.castShadow = elevation > 0.5;
    const sd = g.sunDirection;
    this.moonDir.set(-sd.x, Math.max(0.35, -sd.y), -sd.z).normalize();
    // Moonlight and a soft ambient floor keep dusk and night readable (never pitch black for kids).
    g.moon.intensity = 0.6 * (1 - day) * (1 - 0.5 * overcast);
    g.moon.position.copy(g.moon.target.position).addScaledVector(this.moonDir, 200);
    // Less fill light by day than before, so the sun's shadows read clearly (more fill when overcast).
    g.hemi.intensity = (0.26 + 0.1 * overcast) * day + 0.32 * (1 - day);
    g.hemi.color.copy(HEMI_NIGHT).lerp(HEMI_DAY, day);
    this.engine.scene.environmentIntensity = (0.5 * day + 0.1) * (1 - 0.15 * overcast);
    const at = this.focus?.renderPosition;
    const white = this.indoors || !at ? 0 : Math.max(this.weather.cover, at.y > 40 && this.world.isSnowPeak(at.x, at.z) ? 1 : 0);
    this.glare += (white * day * (1 - 0.6 * overcast) - this.glare) * dampFactor(1.6, dt);
    g.setGlare(this.glare, this.night);

    // Fog: sky-matched by day, warm at sunset, deep blue at night, pale in mist.
    const fog = this.engine.scene.fog as THREE.Fog;
    const sunset = (1 - smoothstep(0, 16, Math.abs(elevation))) * day * 0.7;
    this.fogColor.copy(FOG_DAY).lerp(FOG_OVERCAST, overcast).lerp(FOG_SUNSET, sunset * (1 - overcast)).lerp(FOG_MIST, w.fog * 0.8);
    this.fogColor.lerp(FOG_NIGHT, this.night);
    fog.color.copy(this.fogColor);
    // High up (jetpack, glider, a plane, a skyscraper roof) the air clears: the haze reaches further.
    const cam = this.engine.camera.position;
    const altitude = Math.min(1200, Math.max(0, cam.y - this.world.heightAt(cam.x, cam.z) - 20));
    const falling = Math.max(w.rain, w.hail, w.snow);
    fog.near = lerp(lerp(170, 90, falling), 25, w.fog) + altitude * 0.9;
    fog.far = lerp(lerp(420, 320, falling), 170, w.fog) + altitude * 2.2;
    // Among the high mountains on a clear day you see from peak to peak (the far range takes over where the ground ends).
    const among = smoothstep(-1250, -1900, cam.z) * (1 - w.fog) * (1 - falling);
    fog.near = lerp(fog.near, 130, among);
    fog.far = lerp(fog.far, Math.max(fog.far, 2200), among);

    this.world.farMountains.update(this.fogColor, day > 0.5 ? sd : this.moonDir, day > 0.5 ? g.sun : g.moon, g.hemi, lerp(Math.min(fog.far * 0.82, 330), 376, among), (1 - w.fog) * (1 - 0.55 * falling), among);

    // Sky layers.
    const cu = this.clouds.uniforms;
    cu.uCoverage.value = w.clouds;
    cu.uDarkness.value = w.darkness;
    cu.uDaylight.value = Math.max(day, 0.02);
    cu.uSunDir.value.copy(sd);
    cu.uSunColor.value.copy(g.sun.color);
    this.clouds.update(dt, camera);
    this.nightSky.update(camera, this.night, overcast, this.moonDir);

    // Rain turns to snow up in the cold mountains (checked about once a second).
    const p = this.focus?.renderPosition;
    this.coldCheck -= dt;
    if (p && this.coldCheck <= 0) {
      this.coldCheck = 1;
      this.cold = p.y > 70 || this.world.biomeAt(p.x, p.z) === 'mountains' ? 1 : 0;
    }
    const ground = p ? Math.max(walkY(this.world.map.layout, p.x, p.z, this.world.heightAt(p.x, p.z)), this.world.waterLevel) : 0;
    this.precipitation.update(dt, camera, { rain: w.rain * (1 - this.cold), snow: Math.max(w.snow, w.rain * this.cold), hail: w.hail }, Math.max(day, 0.25), ground);
    // (Rooms are drawn with some of the same materials: no snow in there.)
    snowCover.value = this.indoors ? 0 : this.weather.cover;
    this.rainbow.update(camera, sd, this.weather.rainbow * day * smoothstep(5, 15, elevation) * (1 - falling));

    // Wet streets, glowing windows and lamps.
    const wet = this.weather.wet * (1 - this.cold);
    this.world.setWetness(wet);
    this.world.city.cityMaterials.uNight.value = this.night;
    this.engine.assets.setNight(this.night);
  }
}

const LATITUDE = THREE.MathUtils.degToRad(50);
const DECLINATION = THREE.MathUtils.degToRad(12);

/**
 * Solar elevation and azimuth (degrees; azimuth from north through east,
 * matching `Graphics.setSun`, where east is +X and south is −Z).
 */
export function sunPosition(hour: number): { elevation: number; azimuth: number } {
  const h = THREE.MathUtils.degToRad((hour - 12) * 15);
  const sinEl = Math.sin(LATITUDE) * Math.sin(DECLINATION) + Math.cos(LATITUDE) * Math.cos(DECLINATION) * Math.cos(h);
  const el = Math.asin(clamp(sinEl, -1, 1));
  const cosAz = (Math.sin(DECLINATION) - sinEl * Math.sin(LATITUDE)) / Math.max(1e-4, Math.cos(el) * Math.cos(LATITUDE));
  let az = Math.acos(clamp(cosAz, -1, 1));
  if (h > 0) az = Math.PI * 2 - az;
  return { elevation: THREE.MathUtils.radToDeg(el), azimuth: THREE.MathUtils.radToDeg(az) };
}

export const WEATHER_ICON = { clear: 'sun', cloudy: 'cloud', rain: 'rain', hail: 'hail', snow: 'snow', fog: 'fog' } as const;
export const WEATHER_TEXT = { clear: 'weatherClear', cloudy: 'weatherCloudy', rain: 'weatherRain', hail: 'weatherHail', snow: 'weatherSnow', fog: 'weatherFog' } as const;
