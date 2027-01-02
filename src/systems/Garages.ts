import * as THREE from 'three';
import { CITY, LANDMARK_BLOCKS } from '../config/city';
import { SITES } from '../config/sites';
import type { Engine, GameSystem } from '../core/Engine';
import { Random } from '../core/Random';
import { inUniform, randomLook } from '../entities/npc/CrowdPlanner';
import { NpcRenderer } from '../entities/npc/NpcRenderer';
import { type CrowdContext, type Hazard, Pedestrian } from '../entities/npc/Pedestrian';
import { SpeechBubbles } from '../entities/npc/SpeechBubbles';
import type { Player } from '../entities/Player';
import type { VehicleManager } from '../entities/vehicles/VehicleManager';
import { GARAGE_LAYOUT } from '../world/city/ServiceBuildings';
import type { Money } from './Money';

const TOP = CITY.groundY + CITY.curbHeight;
const REPAIR_TIME = 4;
/** What a repair costs (coins). */
const REPAIR_PRICE = 10;
const MECHANIC: [number, number, number] = [0xf07830, 0x2f4f8f, 0x1c1c1c];

interface Garage {
  x: number;
  z: number;
  bays: Array<{ x: number; z: number }>;
  /** Two mechanics: their home spots (workbench, tyre stack). */
  crew: Pedestrian[];
  home: Array<{ x: number; z: number; facing: number }>;
}

/**
 * Car garages (one in Wonder City, one in every town). Drive into a bay
 * and stop: the mechanics come over, there's a lot of clinking, and the
 * car drives out as good as new. The mechanics potter about at the
 * workbench and the tyres while you're not there.
 */
export class Garages implements GameSystem, CrowdContext {
  readonly hazards: Hazard[] = [];
  private readonly engine: Engine;
  private readonly player: Player;
  private readonly vehicles: VehicleManager;
  private readonly garages: Garage[] = [];
  private readonly renderer = new NpcRenderer(8);
  private readonly bubbles = new SpeechBubbles();
  private readonly rng = new Random(0x6a7a6e);
  private progress = 0;
  /** Coins (a repair costs money); set by main. */
  money: Money | null = null;
  private told = false;
  private clink = 0;
  private ids = 70000;

  constructor(engine: Engine, player: Player, vehicles: VehicleManager) {
    this.engine = engine;
    this.player = player;
    this.vehicles = vehicles;
    engine.scene.add(this.renderer.group, this.bubbles.group);
    SITES.forEach((site, s) => {
      const block = s === 0 ? LANDMARK_BLOCKS.garage : site.garage;
      if (!block) return;
      const x = site.x + block[0] * CITY.pitch;
      const z = site.z + block[1] * CITY.pitch;
      const home = [{ x: x - 9, z: z - 15.8, facing: Math.PI }, { x: x + 11, z: z - 15.2, facing: Math.PI }];
      const crew = home.map((h) => {
        const look = randomLook(this.rng);
        for (let i = 0; i < 10 && look.scale < 0.85; i++) Object.assign(look, randomLook(this.rng));
        inUniform(look, MECHANIC[0], MECHANIC[1]);
        if (this.rng.chance(0.5)) {
          look.hairStyle = 6;
          look.accent = new THREE.Color(MECHANIC[2]);
        }
        const p = new Pedestrian(this.ids++, look, 1.4);
        p.pos.set(h.x, TOP, h.z);
        p.heading = h.facing;
        p.appear = 1;
        p.state = 'look';
        p.timer = 1e9;
        p.target = { kind: 'look', x: h.x, y: TOP, z: h.z, facing: h.facing };
        return p;
      });
      this.garages.push({ x, z, bays: GARAGE_LAYOUT.bays.map((b) => ({ x: x + b.dx, z: z + b.dz })), crew, home });
    });
  }

  update(dt: number): void {
    if (dt <= 0) return;
    const me = this.player.renderPosition;
    const car = this.player.driving;
    let inBay: { g: Garage; bay: { x: number; z: number } } | null = null;
    for (const g of this.garages) {
      if (Math.hypot(g.x - me.x, g.z - me.z) > 160) continue;
      for (const bay of g.bays) {
        if (car && car.spec.kind === 'car' && Math.abs(car.renderPosition.x - bay.x) < GARAGE_LAYOUT.bay.hx && Math.abs(car.renderPosition.z - bay.z) < GARAGE_LAYOUT.bay.hz) inBay = { g, bay };
      }
    }
    // The repair: stand still in a bay with a damaged car.
    if (inBay && car && Math.abs(car.speed) < 1.2) {
      if (car.health >= 1) {
        if (!this.told) this.engine.events.emit('ui:toast', { icon: 'car', text: 'garageAllGood' });
        this.told = true;
      } else {
        if (this.progress === 0) {
          this.engine.events.emit('ui:toast', { icon: 'car', text: 'garageRepairing' });
          // The mechanics come over to the car.
          inBay.g.crew.forEach((p, k) => {
            const x = inBay!.bay.x + (k === 0 ? -2 : 2);
            const z = inBay!.bay.z + (k === 0 ? 1 : -1);
            p.setRoute([{ x, z, crossing: false }], { kind: 'look', x, y: TOP, z, facing: Math.atan2(inBay!.bay.x - x, inBay!.bay.z - z) });
            this.bubbles.say(p.id, k === 0 ? '🔧😊' : '🛠️', 2);
          });
        }
        this.progress += dt;
        this.clink -= dt;
        if (this.clink <= 0) {
          this.clink = 0.35 + Math.random() * 0.3;
          this.engine.events.emit('garage:clink', { x: inBay.bay.x, y: TOP + 0.8, z: inBay.bay.z });
        }
        if (this.progress >= REPAIR_TIME) {
          this.vehicles.repair(car);
          // The bill (short of coins? this time it's on the house).
          const paid = !this.money || this.money.canAfford(REPAIR_PRICE);
          if (paid) this.money?.spend(REPAIR_PRICE, 'moneyRepair');
          this.engine.events.emit('ui:toast', { icon: 'car', text: paid ? 'garageRepaired' : 'garageFree' });
          this.goHome(inBay.g);
          this.progress = 0;
          this.told = true;
        }
      }
    } else {
      if (this.progress > 0) for (const g of this.garages) this.goHome(g);
      this.progress = 0;
      if (!inBay) this.told = false;
    }
    // Mechanics: arms busy whenever they stand at something.
    this.renderer.begin();
    for (const g of this.garages) {
      if (Math.hypot(g.x - me.x, g.z - me.z) > 160) continue;
      for (const p of g.crew) {
        p.update(dt, this);
        if (p.state !== 'walk') p.photoTimer = 0.5;
        this.renderer.add(p.pos, p.heading, p.look, p.pose);
      }
    }
    this.renderer.commit();
    this.bubbles.update(dt, (id, out) => {
      for (const g of this.garages) for (const p of g.crew) if (p.id === id) return (this.renderer.headTop(p.pos, p.look, 0, out), true);
      return false;
    });
  }

  dispose(): void {
    this.renderer.dispose();
    this.bubbles.dispose();
  }

  // ---- CrowdContext -----------------------------------------------------------------

  groundY(): number {
    return TOP;
  }

  arrive(p: Pedestrian): void {
    p.state = 'look';
    p.timer = 1e9;
  }

  finished(p: Pedestrian): void {
    p.timer = 1e9;
  }

  reroute(p: Pedestrian): void {
    const t = p.target;
    if (t) p.setRoute([{ x: t.x, z: t.z, crossing: false }], t);
  }

  private goHome(g: Garage): void {
    g.crew.forEach((p, k) => {
      const h = g.home[k];
      if (h) p.setRoute([{ x: h.x, z: h.z, crossing: false }], { kind: 'look', x: h.x, y: TOP, z: h.z, facing: h.facing });
    });
  }
}
