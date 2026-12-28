import * as THREE from 'three';
import { Random } from '../core/Random';

/** Stars and a soft moon that follow the camera and fade in at night. */
export class NightSky {
  readonly group = new THREE.Group();
  private readonly stars: THREE.Points;
  private readonly moon: THREE.Points;
  private readonly starMaterial: THREE.PointsMaterial;
  private readonly moonMaterial: THREE.PointsMaterial;
  private readonly moonDir = new THREE.Vector3();

  constructor(parent: THREE.Object3D) {
    const rng = new Random(4242);
    const positions: number[] = [];
    const colors: number[] = [];
    for (let i = 0; i < 2200; i++) {
      // Uniform on the upper hemisphere.
      const u = rng.next();
      const v = rng.range(0.03, 1);
      const theta = u * Math.PI * 2;
      const r = Math.sqrt(1 - v * v);
      positions.push(Math.cos(theta) * r * 700, v * 700, Math.sin(theta) * r * 700);
      const b = rng.range(0.45, 1);
      const warm = rng.next() * 0.2;
      colors.push(b, b * (1 - warm * 0.3), b * (1 - warm));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    this.starMaterial = new THREE.PointsMaterial({ size: 1.8, sizeAttenuation: false, vertexColors: true, transparent: true, opacity: 0, depthWrite: false, fog: false });
    this.stars = new THREE.Points(g, this.starMaterial);
    this.stars.frustumCulled = false;
    this.stars.renderOrder = -2;

    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const glow = ctx.createRadialGradient(64, 64, 10, 64, 64, 64);
      glow.addColorStop(0, 'rgba(255,250,235,0.55)');
      glow.addColorStop(1, 'rgba(255,250,235,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, 128, 128);
      ctx.fillStyle = '#fbf6e6';
      ctx.beginPath();
      ctx.arc(64, 64, 20, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(200,195,180,0.5)';
      for (const [x, y, r] of [[58, 58, 5], [71, 68, 4], [62, 73, 3]] as const) {
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    this.moonMaterial = new THREE.PointsMaterial({ map: texture, size: 120, transparent: true, opacity: 0, depthWrite: false, fog: false });
    // One big point, not a sprite: the ambient-occlusion pass skips points, but would draw a sprite as a dark square.
    this.moon = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3)), this.moonMaterial);
    this.moon.frustumCulled = false;
    this.moon.renderOrder = -1;

    this.group.add(this.stars, this.moon);
    this.group.name = 'NightSky';
    parent.add(this.group);
  }

  /** `night` 0..1, `clouds` 0..1 hides stars; `moonDirection` points toward the moon. */
  update(camera: THREE.Camera, night: number, clouds: number, moonDirection: THREE.Vector3): void {
    this.group.position.copy(camera.position);
    this.starMaterial.opacity = night * (1 - clouds * 0.9);
    this.moonMaterial.opacity = night * (1 - clouds * 0.6);
    this.group.visible = night > 0.01;
    this.moonDir.copy(moonDirection).normalize();
    this.moon.position.copy(this.moonDir).multiplyScalar(650);
  }

  dispose(): void {
    this.group.removeFromParent();
    this.stars.geometry.dispose();
    this.starMaterial.dispose();
    this.moon.geometry.dispose();
    this.moonMaterial.map?.dispose();
    this.moonMaterial.dispose();
  }
}
