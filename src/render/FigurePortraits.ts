import * as THREE from 'three';
import { AssetRegistry } from '../core/AssetRegistry';
import type { FigureId } from '../entities/AvatarFigures';
import type { OutfitId } from '../entities/Wardrobe';

const WIDTH = 220;
const HEIGHT = 300;

/**
 * Small pictures of Jimmy and Joy in every outfit, for the menu. They are taken from the real model with the game's
 * own renderer, so a picture always shows exactly what you'll be wearing.
 */
export class FigurePortraits {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly assets: AssetRegistry;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(22, WIDTH / HEIGHT, 0.1, 20);
  private readonly done = new Map<string, HTMLCanvasElement>();

  constructor(renderer: THREE.WebGLRenderer, assets: AssetRegistry) {
    this.renderer = renderer;
    this.assets = assets;
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xb9a894, 1.5));
    const key = new THREE.DirectionalLight(0xfff2de, 2.3);
    key.position.set(-1.6, 2.6, 2.6);
    this.scene.add(key);
  }

  has(figure: FigureId, outfit: OutfitId): boolean {
    return this.done.has(`${figure}/${outfit}`);
  }

  /** The picture (taken the first time it's asked for). `turn`: how far the figure is turned from the camera. */
  get(figure: FigureId, outfit: OutfitId, turn = 0.38): HTMLCanvasElement {
    const id = `${figure}/${outfit}`;
    const known = this.done.get(id);
    if (known && turn === 0.38) return known;
    const model = this.assets.create(`avatar.${figure}`, { outfit });
    model.rotation.y = turn;
    const joint = (name: string): THREE.Object3D | undefined => model.getObjectByName(name);
    joint('mouthO')?.removeFromParent();
    for (const [name, z] of [['armL', 0.13], ['armR', -0.13]] as const) joint(name)?.rotateZ(z);
    joint('head')?.rotateY(-turn * 0.45);
    for (const s of ['L', 'R']) {
      const lid = joint(`lid${s}`);
      if (lid) lid.rotation.x = -0.85;
    }
    this.scene.add(model);
    this.camera.position.set(0, 0.98, 4.55);
    this.camera.lookAt(0, 0.79, 0);

    const r = this.renderer;
    const target = new THREE.WebGLRenderTarget(WIDTH, HEIGHT, { samples: 4, type: THREE.HalfFloatType });
    const before = { target: r.getRenderTarget(), clear: r.getClearColor(new THREE.Color()), alpha: r.getClearAlpha(), shadows: r.shadowMap.autoUpdate };
    r.shadowMap.autoUpdate = false;
    r.setRenderTarget(target);
    r.setClearColor(0x000000, 0);
    r.clear();
    r.render(this.scene, this.camera);
    const px = new Uint16Array(WIDTH * HEIGHT * 4);
    r.readRenderTargetPixels(target, 0, 0, WIDTH, HEIGHT, px);
    r.setRenderTarget(before.target);
    r.setClearColor(before.clear, before.alpha);
    r.shadowMap.autoUpdate = before.shadows;
    target.dispose();
    model.removeFromParent();
    AssetRegistry.disposeGeometries(model);

    const canvas = document.createElement('canvas');
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const image = ctx.createImageData(WIDTH, HEIGHT);
      const from = THREE.DataUtils.fromHalfFloat;
      for (let y = 0; y < HEIGHT; y++) {
        for (let x = 0; x < WIDTH; x++) {
          const i = ((HEIGHT - 1 - y) * WIDTH + x) * 4;
          const o = (y * WIDTH + x) * 4;
          const a = from(px[i + 3]!);
          for (let k = 0; k < 3; k++) {
            // Soft shoulder for the highlights, then sRGB.
            const v = from(px[i + k]!) / Math.max(a, 1e-3);
            const c = v < 0.6 ? v : 0.6 + 0.4 * (1 - Math.exp(-(v - 0.6) / 0.4));
            image.data[o + k] = 255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
          }
          image.data[o + 3] = 255 * a;
        }
      }
      ctx.putImageData(image, 0, 0);
    }
    if (turn === 0.38) this.done.set(id, canvas);
    return canvas;
  }
}
