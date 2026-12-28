import * as THREE from 'three';

/**
 * Real photo-scanned PBR textures (CC0, Poly Haven and ambientCG, 1K JPG) shipped in
 * `public/textures/<pack>/{diff,nor_gl,rough}.jpg`. They are local files,
 * so the game stays fully offline. Loaded once before the world is built;
 * if a file is missing the game quietly keeps its procedural textures.
 */
export type PackId =
  | 'asphalt_02'
  | 'aerial_grass_rock'
  | 'coast_sand_01'
  | 'rock_face'
  // Facade walls (CC0, ambientCG Bricks105 / PaintedPlaster017 / Concrete034; each image spans 2 m × 1 m).
  | 'facade_bricks'
  | 'facade_plaster'
  | 'facade_concrete';

export interface TexturePack {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
  /** Average color of the albedo (linear), so shaders can use it as tint-free detail. */
  mean: THREE.Color;
}

const IDS: readonly PackId[] = ['asphalt_02', 'aerial_grass_rock', 'coast_sand_01', 'rock_face', 'facade_bricks', 'facade_plaster', 'facade_concrete'];
const packs = new Map<PackId, TexturePack>();

/** The pack, if it loaded. */
export function texturePack(id: PackId): TexturePack | null {
  return packs.get(id) ?? null;
}

function averageColor(image: CanvasImageSource): THREE.Color {
  const c = document.createElement('canvas');
  c.width = c.height = 16;
  const ctx = c.getContext('2d');
  if (!ctx) return new THREE.Color(0.5, 0.5, 0.5);
  ctx.drawImage(image, 0, 0, 16, 16);
  const d = ctx.getImageData(0, 0, 16, 16).data;
  let r = 0;
  let g = 0;
  let b = 0;
  for (let i = 0; i < d.length; i += 4) {
    r += d[i] ?? 0;
    g += d[i + 1] ?? 0;
    b += d[i + 2] ?? 0;
  }
  const n = (d.length / 4) * 255;
  return new THREE.Color().setRGB(r / n, g / n, b / n, THREE.SRGBColorSpace);
}

/** Load every pack (in parallel). Never throws: failed packs are simply left out. */
export async function loadTexturePacks(renderer: THREE.WebGLRenderer): Promise<void> {
  const loader = new THREE.TextureLoader();
  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const load = async (url: string, srgb: boolean): Promise<THREE.Texture> => {
    const t = await loader.loadAsync(url);
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = anisotropy;
    return t;
  };
  await Promise.all(IDS.map(async (id) => {
    const base = `${import.meta.env.BASE_URL}textures/${id}/`;
    try {
      const [map, normalMap, roughnessMap] = await Promise.all([load(`${base}diff.jpg`, true), load(`${base}nor_gl.jpg`, false), load(`${base}rough.jpg`, false)]);
      packs.set(id, { map, normalMap, roughnessMap, mean: averageColor(map.image as CanvasImageSource) });
    } catch (err) {
      console.warn(`[textures] ${id} not available, using procedural textures`, err);
    }
  }));
}

export interface WallStrip {
  /** The packs side by side (left to right as asked), each 1/n of the width; repeat-wrapped, mipmapped. */
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  /** Luminance of each pack's average colour (linear), to use a scan as detail over another colour. */
  meanLuma: number[];
}

/**
 * Several packs joined into one strip per map, so a shader can use all of them with three samplers.
 * Null when any of them did not load.
 */
export function wallStrip(ids: readonly PackId[]): WallStrip | null {
  const list = ids.map(texturePack);
  if (list.some((p) => !p)) return null;
  const packs = list as TexturePack[];
  const first = packs[0]!.map.image as HTMLImageElement;
  const w = first.width;
  const h = first.height;
  const strip = (pick: (p: TexturePack) => THREE.Texture, srgb: boolean): THREE.CanvasTexture => {
    const cv = document.createElement('canvas');
    cv.width = w * packs.length;
    cv.height = h;
    const ctx = cv.getContext('2d');
    if (!ctx) throw new Error('2D canvas unavailable');
    packs.forEach((p, i) => ctx.drawImage(pick(p).image as CanvasImageSource, i * w, 0, w, h));
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = packs[0]!.map.anisotropy;
    return t;
  };
  return {
    map: strip((p) => p.map, true),
    normalMap: strip((p) => p.normalMap, false),
    roughnessMap: strip((p) => p.roughnessMap, false),
    meanLuma: packs.map((p) => 0.2126 * p.mean.r + 0.7152 * p.mean.g + 0.0722 * p.mean.b),
  };
}

/** Use a pack on a material (map, normal and roughness), tiled `repeat` times per UV unit. */
export function applyPack(material: THREE.MeshStandardMaterial, id: PackId, repeat: number, normalStrength = 1): boolean {
  const p = texturePack(id);
  if (!p) return false;
  const tile = (t: THREE.Texture): THREE.Texture => {
    const c = t.clone();
    c.repeat.set(repeat, repeat);
    c.needsUpdate = true;
    return c;
  };
  material.map = tile(p.map);
  material.normalMap = tile(p.normalMap);
  material.normalScale.set(normalStrength, normalStrength);
  material.roughnessMap = tile(p.roughnessMap);
  material.needsUpdate = true;
  return true;
}
