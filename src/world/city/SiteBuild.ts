import * as THREE from 'three';
import { CITY } from '../../config/city';
import { RENDER } from '../../config/gameplay';
import type { Engine } from '../../core/Engine';
import { signTexture } from '../../render/ProceduralTextures';
import { placement } from '../Instancing';
import { PropField } from '../PropField';
import type { BoxSpec, SectorBuilders } from './Buildings';
import type { CityMaterials } from './CityMaterials';
import type { BareSpec, LandmarkOutput, PoolSpec, SecretSpec, SignSpec } from './LandmarkKit';
import { MeshBuilder } from './MeshBuilder';
import type { Poi } from './Poi';

const BOX_CELL = 32;
const PAVED = CITY.groundY + CITY.curbHeight;
function cellKey(cx: number, cz: number): number {
  return (cx + 1000) * 2000 + (cz + 1000);
}

interface Cullable {
  object: THREE.Object3D;
  center: THREE.Vector3;
  radius: number;
}

/**
 * Everything generated for one area (a town, the airport, the highways…):
 * merged sector meshes, windowed prop instances, signs, pools, solid boxes
 * for physics and POIs for pedestrians. Built on demand, disposed when far.
 */
export class SiteBuild {
  readonly group = new THREE.Group();
  readonly boxes: BoxSpec[] = [];
  readonly pois: Poi[] = [];
  readonly out: LandmarkOutput;

  private readonly engine: Engine;
  private readonly materials: CityMaterials;
  private readonly sectors = new Map<string, SectorBuilders>();
  private readonly placements = new Map<string, THREE.Matrix4[]>();
  private readonly signs: SignSpec[] = [];
  /** Water surfaces (fountains, ponds); ducks look for these. */
  readonly pools: PoolSpec[] = [];
  /** Hidden easter-egg spots (secret stones in parks). */
  readonly secrets: SecretSpec[] = [];
  /** Lawn areas covered by paths, floors or sand (grass skips these). */
  readonly bare: BareSpec[] = [];
  private readonly boxGrid = new Map<number, number[]>();
  private readonly cullables: Cullable[] = [];
  private readonly disposables: Array<{ dispose(): void }> = [];
  private readonly props: PropField;

  constructor(engine: Engine, materials: CityMaterials, name: string) {
    this.engine = engine;
    this.materials = materials;
    this.group.name = name;
    this.props = new PropField(engine.assets);
    this.group.add(this.props.group);
    this.out = {
      boxes: this.boxes,
      signs: this.signs,
      pools: this.pools,
      secrets: this.secrets,
      bare: this.bare,
      pois: (poi) => this.pois.push(poi),
      props: {
        add: (id, x, y, z, rotY, scale = 1) => {
          // A tree on a lawn or in a planter needs no iron grate.
          const asset = id === 'city.tree' && Math.abs(y - PAVED) > 0.05 ? 'city.tree.lawn' : id;
          const list = this.placements.get(asset) ?? [];
          list.push(placement(x, y, z, rotY, scale));
          this.placements.set(asset, list);
          // Every bench is somewhere to sit (the sitter faces the bench's front, local +Z).
          if (asset === 'city.bench') this.pois.push({ kind: 'bench', x: x + Math.sin(rotY) * 0.35, y, z: z + Math.cos(rotY) * 0.35, facing: rotY });
        },
      },
    };
  }

  /** Merged geometry builders for the 256 m sector containing (x, z). */
  sectorFor = (x: number, z: number): SectorBuilders => {
    const key = `${Math.floor(x / 256)},${Math.floor(z / 256)}`;
    let s = this.sectors.get(key);
    if (!s) {
      s = {
        facade: new MeshBuilder(true),
        roofFlat: new MeshBuilder(),
        roofTiles: new MeshBuilder(),
        detail: new MeshBuilder(),
        stone: new MeshBuilder(),
        metal: new MeshBuilder(),
        fine: new MeshBuilder(),
        asphalt: new MeshBuilder(),
        concrete: new MeshBuilder(),
        clinker: new MeshBuilder(),
        gravel: new MeshBuilder(),
        street: new MeshBuilder(),
        markings: new MeshBuilder(),
        glass: new MeshBuilder(),
      };
      this.sectors.set(key, s);
    }
    return s;
  };

  /** Turn everything recorded so far into meshes. */
  finish(parent: THREE.Object3D): void {
    const m = this.materials;
    for (const s of this.sectors.values()) {
      const pairs: Array<[MeshBuilder, THREE.Material, boolean]> = [
        [s.facade, m.facade, true],
        [s.roofFlat, m.roofFlat, true],
        [s.roofTiles, m.roofTiles, true],
        [s.detail, m.detail, true],
        [s.stone, m.stone, true],
        [s.metal, m.metal, true],
        [s.fine, m.metal, false],
        [s.asphalt, m.asphalt, false],
        [s.concrete, m.concrete, true],
        [s.clinker, m.clinker, false],
        [s.gravel, m.gravel, false],
        [s.street, m.street, false],
        [s.markings, m.markings, false],
        [s.glass, m.glass, false],
      ];
      for (const [builder, material, shadow] of pairs) this.addMesh(builder.build(), material, shadow);
    }
    this.sectors.clear();

    for (const [asset, transforms] of this.placements) this.props.add(asset, transforms);
    for (const sign of this.signs) this.addSign(sign);
    for (const pool of this.pools) {
      const disc = new THREE.CircleGeometry(pool.radius, 40).rotateX(-Math.PI / 2);
      const uv = disc.getAttribute('uv') as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * pool.radius * 0.45, uv.getY(i) * pool.radius * 0.45);
      const mesh = new THREE.Mesh(disc, m.water);
      mesh.position.set(pool.x, pool.y, pool.z);
      this.group.add(mesh);
      this.cullables.push({ object: mesh, center: mesh.position.clone(), radius: pool.radius });
    }
    this.boxes.forEach((b, i) => {
      for (let cz = Math.floor((b.z - b.hz) / BOX_CELL); cz <= Math.floor((b.z + b.hz) / BOX_CELL); cz++) {
        for (let cx = Math.floor((b.x - b.hx) / BOX_CELL); cx <= Math.floor((b.x + b.hx) / BOX_CELL); cx++) {
          const key = cellKey(cx, cz);
          const list = this.boxGrid.get(key) ?? [];
          list.push(i);
          this.boxGrid.set(key, list);
        }
      }
    });
    parent.add(this.group);
  }

  forEachBoxNear(x: number, z: number, radius: number, visit: (index: number, box: BoxSpec) => void): void {
    const seen = new Set<number>();
    for (let cz = Math.floor((z - radius) / BOX_CELL); cz <= Math.floor((z + radius) / BOX_CELL); cz++) {
      for (let cx = Math.floor((x - radius) / BOX_CELL); cx <= Math.floor((x + radius) / BOX_CELL); cx++) {
        for (const i of this.boxGrid.get(cellKey(cx, cz)) ?? []) {
          if (seen.has(i)) continue;
          seen.add(i);
          const b = this.boxes[i];
          if (!b) continue;
          const dx = Math.max(Math.abs(x - b.x) - b.hx, 0);
          const dz = Math.max(Math.abs(z - b.z) - b.hz, 0);
          if (dx * dx + dz * dz <= radius * radius) visit(i, b);
        }
      }
    }
  }

  update(focus: THREE.Vector3): void {
    const limit = RENDER.fogFar + 80;
    // (Horizontal distance: from high up — a plane, a tower roof — the town below still shows.)
    for (const c of this.cullables) c.object.visible = Math.hypot(c.center.x - focus.x, c.center.z - focus.z) - c.radius < limit;
    this.props.update(focus.x, focus.z);
  }

  dispose(): void {
    this.props.dispose();
    this.group.traverse((node) => {
      if (node instanceof THREE.Mesh) node.geometry.dispose();
    });
    for (const d of this.disposables) d.dispose();
    this.group.removeFromParent();
  }

  private addMesh(geometry: THREE.BufferGeometry | null, material: THREE.Material, castShadow: boolean): void {
    if (!geometry) return;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    this.group.add(mesh);
    const sphere = geometry.boundingSphere ?? new THREE.Sphere();
    this.cullables.push({ object: mesh, center: sphere.center.clone(), radius: sphere.radius });
  }

  private addSign(sign: SignSpec): void {
    const texture = signTexture(this.engine.i18n.t(sign.text), sign.background, sign.foreground);
    const material = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2 });
    this.disposables.push(texture, material);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(sign.width, (sign.width * 192) / 1024), material);
    mesh.position.set(sign.x, sign.y, sign.z);
    mesh.rotation.y = sign.rotY;
    this.group.add(mesh);
    this.cullables.push({ object: mesh, center: mesh.position.clone(), radius: sign.width });
  }
}
