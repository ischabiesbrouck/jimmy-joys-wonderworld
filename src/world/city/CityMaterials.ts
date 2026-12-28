import * as THREE from 'three';
import {
  asphaltTexture,
  macroNoiseTexture,
  roofGravelTexture,
  roofTilesTexture,
  waterNormalTexture,
} from '../../render/ProceduralTextures';
import { type Ground, clinkerGround, disposeGround, gravelGround, paverGround, streetGround } from '../../render/GroundTextures';
import { addSnow } from '../../render/SnowCover';
import { addMacroVariation } from '../../render/SurfaceLayers';
import { applyPack, texturePack, wallStrip } from '../../render/TexturePacks';
import { createFacadeAtlas } from './FacadeAtlas';
import { facadeMaterial, stoneMaterial } from './FacadeShader';

/**
 * Shared city materials. Facade UVs are in "bays × floors" and `aStyle` picks
 * the facade style; see FacadeShader for the glass, rooms and walls.
 */
export class CityMaterials {
  readonly facade: THREE.MeshStandardMaterial;
  /** Coursed stone for modelled parts (piers, cornices, ledges). */
  readonly stone: THREE.MeshStandardMaterial;
  readonly roofFlat: THREE.MeshStandardMaterial;
  readonly roofTiles: THREE.MeshStandardMaterial;
  readonly detail: THREE.MeshStandardMaterial;
  readonly metal: THREE.MeshStandardMaterial;
  readonly asphalt: THREE.MeshStandardMaterial;
  readonly concrete: THREE.MeshStandardMaterial;
  readonly clinker: THREE.MeshStandardMaterial;
  readonly gravel: THREE.MeshStandardMaterial;
  readonly street: THREE.MeshStandardMaterial;
  readonly markings: THREE.MeshStandardMaterial;
  readonly glass: THREE.MeshStandardMaterial;
  readonly water: THREE.MeshStandardMaterial;
  /** 0 = day, 1 = night: lights windows. */
  readonly uNight = { value: 0 };
  private readonly textures: THREE.Texture[] = [];
  private readonly grounds: Ground[] = [];

  /** Rain makes streets and pavements darker and mirror-like (GTA-style wet roads). */
  setWetness(wet: number): void {
    this.asphalt.roughness = 0.92 - 0.72 * wet;
    this.asphalt.color.setScalar(1 - 0.35 * wet);
    this.concrete.roughness = 0.9 - 0.5 * wet;
    this.concrete.color.setScalar(1 - 0.2 * wet);
    this.clinker.roughness = 1 - 0.55 * wet;
    this.clinker.color.setScalar(1 - 0.25 * wet);
    this.gravel.color.setScalar(1 - 0.3 * wet);
    this.street.roughness = 1 - 0.5 * wet;
    this.street.color.setScalar(1 - 0.2 * wet);
    this.markings.roughness = 0.6 - 0.35 * wet;
    this.roofFlat.roughness = 0.95 - 0.4 * wet;
  }

  /** Ripples drift over ponds and fountains. */
  flow(time: number): void {
    this.water.normalMap?.offset.set(time * 0.021, time * 0.013);
  }

  constructor() {
    const atlas = createFacadeAtlas();
    this.keep(atlas.map);
    this.keep(atlas.normalMap);
    const grime = this.keep(macroNoiseTexture());
    // Real scanned bricks, plaster and concrete (CC0, ambientCG) when the packs are installed.
    const walls = wallStrip(['facade_bricks', 'facade_plaster', 'facade_concrete']);
    if (walls) for (const t of [walls.map, walls.normalMap, walls.roughnessMap]) this.keep(t);
    this.facade = facadeMaterial(atlas, walls, grime, { uNight: this.uNight });
    this.stone = stoneMaterial(texturePack('facade_concrete'), grime, { uNight: this.uNight });

    this.roofFlat = new THREE.MeshStandardMaterial({ map: this.keep(roofGravelTexture()), vertexColors: true, roughness: 0.95 });
    this.roofTiles = new THREE.MeshStandardMaterial({ map: this.keep(roofTilesTexture()), vertexColors: true, roughness: 0.8 });
    this.detail = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 });
    this.metal = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.75 });
    this.asphalt = new THREE.MeshStandardMaterial({ map: this.keep(asphaltTexture()), roughness: 0.92 });
    // Slabs, clinkers, gravel, and the stone and iron of the street.
    const laid = (ground: Ground, options: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial => {
      this.grounds.push(ground);
      return new THREE.MeshStandardMaterial({ map: ground.map, normalMap: ground.normalMap, roughnessMap: ground.surface, vertexColors: true, roughness: 1, ...options });
    };
    this.concrete = laid(paverGround());
    this.clinker = laid(clinkerGround());
    this.gravel = laid(gravelGround());
    const street = streetGround();
    this.street = laid(street, { metalnessMap: street.surface, metalness: 1, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    this.concrete.normalScale.set(0.9, 0.9);
    // Real photo-scanned asphalt when the texture pack is installed (procedural otherwise).
    applyPack(this.asphalt, 'asphalt_02', 3, 0.8);
    // A layer of large-scale variation (patches, oil and damp spots) over the tiling surfaces.
    addMacroVariation(this.asphalt, grime, { size: 38, amount: 0.16, stains: 0.28, key: 'asphalt' });
    addMacroVariation(this.concrete, grime, { size: 22, amount: 0.12, stains: 0.18, key: 'paver' });
    addMacroVariation(this.clinker, grime, { size: 15, amount: 0.16, stains: 0.2, key: 'paver' });
    addMacroVariation(this.gravel, grime, { size: 12, amount: 0.18, stains: 0, key: 'paver' });
    addMacroVariation(this.roofFlat, grime, { size: 30, amount: 0.2, stains: 0.15, key: 'roof' });
    this.markings = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.6,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    // Paint on the road wears off under the wheels.
    addMacroVariation(this.markings, grime, { size: 3.5, amount: 0.3, stains: 0.45, key: 'markings' });
    // Snow settles on whatever faces up; streets are driven bare again for a part.
    addSnow(this.asphalt, { amount: 0.6, key: 'asphalt' });
    addSnow(this.markings, { amount: 0.6, key: 'markings' });
    for (const m of [this.concrete, this.clinker, this.gravel, this.street]) addSnow(m, { amount: 0.85, key: 'paver' });
    for (const m of [this.roofFlat, this.roofTiles, this.detail, this.stone, this.metal]) addSnow(m, { amount: 0.95, key: 'roof' });
    this.glass = new THREE.MeshStandardMaterial({
      color: 0xbcd8ea,
      transparent: true,
      opacity: 0.35,
      roughness: 0.05,
      metalness: 0.3,
      depthWrite: false,
    });
    this.water = new THREE.MeshStandardMaterial({ color: 0x2a86b0, roughness: 0.04, metalness: 0.1, transparent: true, opacity: 0.85, normalMap: this.keep(waterNormalTexture()) });
    this.water.normalScale.set(0.12, 0.12);
  }

  dispose(): void {
    for (const m of [this.facade, this.stone, this.roofFlat, this.roofTiles, this.detail, this.metal, this.asphalt, this.concrete, this.clinker, this.gravel, this.street, this.markings, this.glass, this.water]) {
      m.dispose();
    }
    for (const t of this.textures) t.dispose();
    for (const g of this.grounds) disposeGround(g);
  }

  private keep<T extends THREE.Texture>(texture: T): T {
    this.textures.push(texture);
    return texture;
  }
}
