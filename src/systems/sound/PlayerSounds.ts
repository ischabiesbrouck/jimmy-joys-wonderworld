import { CITY } from '../../config/city';
import { PLAYER } from '../../config/gameplay';
import type { Engine } from '../../core/Engine';
import type { Vec3Like } from '../../core/EventBus';
import type { Player } from '../../entities/Player';
import type { WorldGenerator } from '../../world/WorldGenerator';
import type { AudioEngine } from '../../audio/AudioEngine';
import type { Sfx, Surface } from '../../audio/Sfx';
import { Loop } from '../../audio/Synth';
import type { Voices } from '../../audio/Voices';
import { snowCover } from '../../render/SnowCover';

const CENTER_OFFSET = PLAYER.halfHeight + PLAYER.radius;

/**
 * Everything the explorer sounds like: footsteps that match the ground
 * (grass, pavement, sand, snow, wood indoors, splashy shallows), jumps,
 * flips, landings, rolls, skids, swimming strokes, the glider and the wind
 * rushing past it, panting when tired, and a cheerful "hi!" when waving.
 */
export class PlayerSounds {
  private readonly engine: Engine;
  private readonly world: WorldGenerator;
  private readonly player: Player;
  private readonly sfx: Sfx;
  private readonly voices: Voices;
  private readonly glideWind: Loop;
  /** The jetpack's roar and the lightsaber's hum. */
  private readonly jetRoar: Loop;
  private readonly saberHum: Loop;
  /** Runners hissing over the snow. */
  private readonly sledHiss: Loop;
  private readonly offs: Array<() => void>;
  private stride = 0;
  private swimTimer = 0;
  private pantTimer = 0;
  private wasRolling = false;
  private readonly last = { x: 0, z: 0 };

  constructor(engine: Engine, audio: AudioEngine, world: WorldGenerator, player: Player, sfx: Sfx, voices: Voices) {
    this.engine = engine;
    this.world = world;
    this.player = player;
    this.sfx = sfx;
    this.voices = voices;
    this.glideWind = new Loop(audio, 'sfx', 'pink', 'bandpass', 900);
    this.jetRoar = new Loop(audio, 'sfx', 'noise', 'lowpass', 500);
    this.saberHum = new Loop(audio, 'sfx', 'sawtooth', 'lowpass', 380, false, [92, 93.4]);
    this.sledHiss = new Loop(audio, 'sfx', 'noise', 'bandpass', 1500);
    const ev = engine.events;
    const feet = (): Vec3Like => this.feet();
    this.offs = [
      ev.on('player:jetpack', ({ on }) => sfx.jetpackStrap(feet(), on)),
      ev.on('player:thrust', ({ on }) => {
        if (on) sfx.jetIgnite(feet());
      }),
      ev.on('saber:toggle', ({ on, position }) => sfx.saber(position, on)),
      ev.on('player:swing', ({ position }) => sfx.saberSwing(position)),
      ev.on('secret:hop', ({ count, position }) => sfx.secretHop(position, count)),
      ev.on('player:jump', ({ position }) => sfx.jump(position)),
      ev.on('player:doubleJump', ({ position }) => sfx.doubleJump(position)),
      ev.on('player:land', ({ impactSpeed, position, roll }) => {
        sfx.land(position, impactSpeed, this.surface(position));
        if (roll) sfx.roll(position);
      }),
      ev.on('player:climb', () => sfx.climb(feet())),
      ev.on('player:glide', ({ open }) => sfx.glider(feet(), open)),
      ev.on('player:water', ({ inWater }) => {
        if (inWater) sfx.splash(feet(), Math.abs(player.velocity.y) > 4);
      }),
      ev.on('player:dust', ({ position, amount }) => {
        if (amount > 0.5) sfx.skid(position);
      }),
      ev.on('player:wave', ({ position }) => voices.speak({ x: position.x, y: position.y + 1.3, z: position.z }, true, '👋 Hi', player.figure === 'joy' ? 23 : 7)),
      ev.on('player:slip', ({ position }) => voices.speak({ x: position.x, y: position.y + 1.3, z: position.z }, true, 'Oei!', player.figure === 'joy' ? 23 : 7)),
      ev.on('player:sled', () => sfx.climb(feet())),
      ev.on('player:bumpPerson', ({ position }) => sfx.bonk(position, false)),
    ];
  }

  update(dt: number): void {
    if (dt <= 0) return;
    const p = this.player;
    const at = this.feet();
    const moved = Math.hypot(at.x - this.last.x, at.z - this.last.z);
    this.last.x = at.x;
    this.last.z = at.z;
    const speed = Math.hypot(p.velocity.x, p.velocity.z);

    // Footsteps: one per stride length travelled on the ground.
    if (p.onGround && !p.sled.on && !p.driving && !p.actions.riding && !p.actions.seat && moved < 2) {
      this.stride += moved;
      const strideLen = speed > 7 ? 1.25 : speed > 4 ? 1.0 : 0.75;
      if (this.stride > strideLen) {
        this.stride = 0;
        this.sfx.step(this.surface(at), at, speed > 6);
      }
    }
    // Swimming strokes.
    this.swimTimer -= dt;
    if (p.isSwimming && speed > 0.5 && this.swimTimer <= 0) {
      this.swimTimer = 0.75;
      this.sfx.swimStroke(at);
    }
    // Panting while out of breath.
    this.pantTimer -= dt;
    if ((p.actions.tired || p.actions.stamina < 0.12) && this.pantTimer <= 0) {
      this.pantTimer = p.actions.tired ? 0.55 : 0.8;
      this.sfx.pant({ x: at.x, y: at.y + 1.2, z: at.z });
    }
    // The dodge roll (keyboard R) starts.
    const rolling = p.actions.roll > 0;
    if (rolling && !this.wasRolling) this.sfx.roll(at);
    this.wasRolling = rolling;
    // Wind rushing past while gliding (louder and brighter when diving).
    if (p.isGliding) {
      const v = Math.hypot(p.velocity.x, p.velocity.y, p.velocity.z);
      this.glideWind.set(0.04 + v * 0.012);
      this.glideWind.setCutoff(500 + v * 70);
    } else {
      this.glideWind.set(0);
    }
    this.sledHiss.set(p.sled.on && p.onGround ? Math.min(0.09, speed * 0.009) : 0, 0.08);
    this.sledHiss.setCutoff(1100 + speed * 110);
    // Jetpack roar (brighter while climbing fast) and the saber's low hum.
    const thrust = p.jetpack.thrust;
    this.jetRoar.set(thrust * 0.16);
    this.jetRoar.setCutoff(450 + thrust * 900 + Math.max(0, p.velocity.y) * 40);
    this.saberHum.set(p.saber.on ? 0.035 : 0, 0.08);
  }

  dispose(): void {
    this.offs.forEach((off) => off());
    this.glideWind.stop();
    this.jetRoar.stop();
    this.saberHum.stop();
    this.sledHiss.stop();
  }

  private feet(): Vec3Like {
    const r = this.player.renderPosition;
    return { x: r.x, y: r.y - CENTER_OFFSET, z: r.z };
  }

  /** What the explorer is standing on. */
  private surface(at: Vec3Like): Surface {
    if (this.player.indoors) return 'wood';
    if (at.y < this.world.waterLevel + 0.25) return 'water';
    if (snowCover.value > 0.4) return 'snow';
    const kind = this.world.map.layout.groundAt(at.x, at.z);
    if (kind === 'street' || kind === 'sidewalk' || kind === 'paved') return 'hard';
    if (kind === 'grass') return 'grass';
    // Highways and the harbor quay are hard too.
    if (at.y > CITY.groundY - 0.5 && this.world.isRoad(at.x, at.z)) return 'hard';
    const biome = this.world.biomeAt(at.x, at.z);
    if (biome === 'desert' || biome === 'beach' || biome === 'ocean') return 'sand';
    if (biome === 'mountains' && at.y > 70) return 'snow';
    return 'grass';
  }
}
