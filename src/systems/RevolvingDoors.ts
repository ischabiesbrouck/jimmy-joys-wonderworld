import * as THREE from 'three';
import type { Engine, GameSystem } from '../core/Engine';
import type { Player } from '../entities/Player';
import { LANDMARK_ENTRANCES } from '../interiors/Entrances';
import { TOP } from '../world/city/LandmarkKit';
import { portalTowers } from '../world/city/PortalTower';
import type { WorldGenerator } from '../world/WorldGenerator';

const POOL = 14;
const RANGE = 110;
const R = 1.35;
const HEIGHT = 2.6;

interface Door {
  group: THREE.Group;
  wings: THREE.Group;
  speed: number;
  key: string;
}

/**
 * Revolving doors at the office towers' lobby entrances: a glass drum with
 * a metal canopy and four glass wings that turn slowly all the time and
 * quickly when someone walks through. A small pool of door models is moved
 * to the nearest tower doors as the explorer walks around.
 */
export class RevolvingDoors implements GameSystem {
  private readonly engine: Engine;
  private readonly world: WorldGenerator;
  private readonly player: Player;
  private readonly doors: Door[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private scan = 0;

  constructor(engine: Engine, world: WorldGenerator, player: Player) {
    this.engine = engine;
    this.world = world;
    this.player = player;
    const metal = new THREE.MeshStandardMaterial({ color: 0x3a3f45, metalness: 0.8, roughness: 0.3 });
    const glass = new THREE.MeshStandardMaterial({ color: 0xcfe8ff, metalness: 0.2, roughness: 0.05, transparent: true, opacity: 0.32, side: THREE.DoubleSide, depthWrite: false });
    const disc = new THREE.CylinderGeometry(R + 0.12, R + 0.12, 0.28, 32);
    const floor = new THREE.CylinderGeometry(R, R, 0.03, 32);
    // Curved glass sides: two arcs of the drum, open toward the street and the lobby.
    const arc = new THREE.CylinderGeometry(R, R, HEIGHT, 24, 1, true, Math.PI / 2 - 0.85, 1.7);
    const arc2 = arc.clone().rotateY(Math.PI);
    const wing = new THREE.BoxGeometry(R - 0.05, HEIGHT - 0.1, 0.04).translate((R - 0.05) / 2, 0, 0);
    const post = new THREE.CylinderGeometry(0.06, 0.06, HEIGHT, 10);
    const edge = new THREE.BoxGeometry(0.05, HEIGHT - 0.1, 0.07).translate(R - 0.05, 0, 0);
    this.geometries.push(disc, floor, arc, arc2, wing, post, edge);
    this.materials.push(metal, glass);
    for (let i = 0; i < POOL; i++) {
      const group = new THREE.Group();
      const top = new THREE.Mesh(disc, metal);
      top.position.y = HEIGHT + 0.14;
      const base = new THREE.Mesh(floor, metal);
      base.position.y = 0.015;
      const sideA = new THREE.Mesh(arc, glass);
      sideA.position.y = HEIGHT / 2;
      const sideB = new THREE.Mesh(arc2, glass);
      sideB.position.y = HEIGHT / 2;
      const wings = new THREE.Group();
      wings.position.y = HEIGHT / 2;
      wings.add(new THREE.Mesh(post, metal));
      for (let k = 0; k < 4; k++) {
        const w = new THREE.Group();
        w.rotation.y = (k * Math.PI) / 2;
        w.add(new THREE.Mesh(wing, glass), new THREE.Mesh(edge, metal));
        wings.add(w);
      }
      group.add(top, base, sideA, sideB, wings);
      group.visible = false;
      engine.scene.add(group);
      this.doors.push({ group, wings, speed: 0.4, key: '' });
    }
  }

  update(dt: number): void {
    const p = this.player.renderPosition;
    this.scan -= dt;
    if (this.scan <= 0) {
      this.scan = 1;
      this.place(p);
    }
    for (const d of this.doors) {
      if (!d.group.visible) continue;
      const near = Math.hypot(d.group.position.x - p.x, d.group.position.z - p.z) < 3.2;
      d.speed += ((near ? 2.2 : 0.45) - d.speed) * Math.min(1, dt * 3);
      d.wings.rotation.y += d.speed * dt;
    }
  }

  dispose(): void {
    for (const d of this.doors) d.group.removeFromParent();
    this.geometries.forEach((g) => g.dispose());
    this.materials.forEach((m) => m.dispose());
  }

  /** Put the door models on the nearest tower entrances (the facade line, half inside the building). */
  private place(p: THREE.Vector3): void {
    if (this.player.indoors) {
      for (const d of this.doors) d.group.visible = false;
      return;
    }
    const spots: Array<{ key: string; x: number; y: number; z: number; facing: number; d: number }> = [];
    for (const t of portalTowers()) {
      const d = Math.hypot(t.doorX - p.x, t.doorZ - p.z);
      if (d < RANGE * 2) spots.push({ key: `pt${t.site}`, x: t.doorX, y: TOP, z: t.doorZ - 1.6, facing: 0, d });
    }
    for (const q of this.world.city.poisNear(p.x, p.z, RANGE)) {
      if (q.kind !== 'lobby' || this.world.map.layout.siteAt(q.x, q.z) < 0) continue;
      if (LANDMARK_ENTRANCES.some((e) => Math.hypot(e.x - q.x, e.z - q.z) < 9)) continue;
      // The POI stands 1.2 m in front of the facade, facing it.
      spots.push({ key: `${Math.round(q.x)},${Math.round(q.z)}`, x: q.x + Math.sin(q.facing) * 1.2, y: q.y, z: q.z + Math.cos(q.facing) * 1.2, facing: q.facing, d: Math.hypot(q.x - p.x, q.z - p.z) });
    }
    spots.sort((a, b) => a.d - b.d);
    const chosen = spots.slice(0, POOL);
    // Keep doors that are still wanted where they are (so they don't jump), reuse the rest.
    const free = this.doors.filter((d) => !chosen.some((s) => s.key === d.key));
    for (const s of chosen) {
      if (this.doors.some((d) => d.key === s.key && d.group.visible)) continue;
      const d = free.pop();
      if (!d) break;
      d.key = s.key;
      d.group.position.set(s.x, s.y, s.z);
      d.group.rotation.y = s.facing;
      d.group.visible = true;
    }
    for (const d of free) {
      d.group.visible = false;
      d.key = '';
    }
  }
}
