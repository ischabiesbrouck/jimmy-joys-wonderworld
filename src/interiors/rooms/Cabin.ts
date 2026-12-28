import * as THREE from 'three';
import type { InteriorKit } from '../InteriorKit';
import { board, carpet } from '../RoomTextures';
import type { RoomContent, RoomContext, RoomSpot } from './RoomTypes';

const W = 8;
const D = 58;
const H = 3.3;
const hw = W / 2;
const hd = D / 2;

/**
 * The view out of the windows: sky, drifting clouds and (low down) the
 * ground, redrawn every frame. Altitude 0 = on the ground, 1 = cruising
 * above the clouds.
 */
class WindowView {
  readonly texture: THREE.CanvasTexture;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly clouds = Array.from({ length: 9 }, () => ({ x: Math.random() * 256, y: Math.random(), r: 14 + Math.random() * 26, layer: Math.random() }));
  private t = 0;

  constructor() {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    this.ctx = c.getContext('2d') as CanvasRenderingContext2D;
    this.texture = new THREE.CanvasTexture(c);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.draw(0, 0);
  }

  draw(dt: number, altitude: number): void {
    this.t += dt;
    const g = this.ctx;
    const sky = g.createLinearGradient(0, 0, 0, 256);
    sky.addColorStop(0, altitude > 0.5 ? '#3f7fd8' : '#8fc4f0');
    sky.addColorStop(1, '#dff0ff');
    g.fillStyle = sky;
    g.fillRect(0, 0, 256, 256);
    // The ground sinks out of sight as we climb (and rushes past on the runway).
    const horizon = 150 + altitude * 160;
    if (horizon < 256) {
      g.fillStyle = altitude < 0.05 ? '#7a7f88' : '#6a9a4a';
      g.fillRect(0, horizon, 256, 256 - horizon);
      if (altitude < 0.05) {
        g.fillStyle = '#f4f4f0';
        for (let x = (-this.t * 300) % 64; x < 256; x += 64) g.fillRect(x, horizon + 30, 30, 5);
      } else {
        g.fillStyle = '#4f7a3a';
        for (let x = (-this.t * 40) % 50; x < 256; x += 50) g.fillRect(x, horizon + 10, 24, 12);
      }
    }
    // Clouds stream backwards: faster when low, fluffy and slow above them.
    const speed = 20 + (1 - altitude) * 40;
    for (const c of this.clouds) {
      c.x -= dt * speed * (0.6 + c.layer);
      if (c.x < -60) {
        c.x = 300;
        c.y = Math.random();
      }
      const y = altitude > 0.7 ? 180 + c.y * 70 : 40 + c.y * 120 + (1 - altitude) * 40;
      g.fillStyle = 'rgba(255,255,255,0.9)';
      for (let k = 0; k < 3; k++) {
        g.beginPath();
        g.arc(c.x + k * c.r * 0.8, y - (k === 1 ? c.r * 0.4 : 0), c.r * (k === 1 ? 1 : 0.75), 0, Math.PI * 2);
        g.fill();
      }
    }
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.texture.dispose();
  }
}

/** A seat facing forward (+Z is the front of the plane): cushion, back, armrests, headrest cover. */
function seat(kit: InteriorKit, x: number, z: number, wide: boolean, fabric: THREE.Material, cover: THREE.Material): void {
  const w = wide ? 0.42 : 0.3;
  kit.box(x - w, 0, z - 0.3, x + w, 0.42, z + 0.25, fabric);
  kit.box(x - w, 0.42, z - 0.35, x + w, 1.25, z - 0.22, fabric);
  kit.box(x - w * 0.8, 1.05, z - 0.37, x + w * 0.8, 1.25, z - 0.34, cover, false);
  kit.box(x - w - 0.04, 0.42, z - 0.3, x - w, 0.62, z + 0.2, 0x3a3f45, false);
  kit.box(x + w, 0.42, z - 0.3, x + w + 0.04, 0.62, z + 0.2, 0x3a3f45, false);
}

/** A toilet cubicle against a side wall: door opening toward the aisle, toilet, little sink and mirror. */
function toilet(kit: InteriorKit, side: number, z: number): { x: number; z: number; hx: number; hz: number } {
  const wall = kit.mat(0xe8e4dc, { rough: 0.6 });
  const xi = side * (hw - 1.6);
  const xo = side * hw;
  const x0 = Math.min(xi, xo);
  const x1 = Math.max(xi, xo);
  kit.box(x0, 0, z - 0.85, x1, H, z - 0.8, wall);
  kit.box(x0, 0, z + 0.8, x1, H, z + 0.85, wall);
  // Front wall with a door gap facing the aisle.
  kit.box(xi - 0.05, 0, z - 0.8, xi + 0.05, H, z - 0.35, wall);
  kit.box(xi - 0.05, 2.1, z - 0.35, xi + 0.05, H, z + 0.8, wall);
  kit.box(xi - 0.05, 0, z + 0.45, xi + 0.05, 2.1, z + 0.8, wall);
  const cx = side * (hw - 0.75);
  kit.cylinder(cx + side * 0.3, 0, z + 0.35, 0.22, 0.42, kit.mat(0xffffff, { rough: 0.2 }));
  kit.box(cx + side * 0.45, 0.42, z + 0.1, cx + side * 0.6, 0.9, z + 0.6, 0xffffff, false);
  kit.box(cx - 0.25, 0.8, z - 0.75, cx + 0.25, 0.9, z - 0.45, kit.mat(0xf4f4f0, { rough: 0.2 }));
  kit.box(cx - 0.3, 1.2, z - 0.8, cx + 0.3, 1.8, z - 0.78, kit.mat(0xcfe8ff, { rough: 0.02, metal: 0.9 }), false);
  kit.panel(board('🚻', [], '#1d2a44', '#ffffff', 256, 160), xi - side * 0.07, 2.4, z + 0.1, 0.5, 0.3, side > 0 ? -Math.PI / 2 : Math.PI / 2, 0.6);
  return { x: cx, z, hx: 0.75, hz: 0.75 };
}

/**
 * A wide-body airliner cabin (58 m long, two aisles) for flights: the
 * boarding door at the front, a galley with flight attendants, toilets front
 * and back, business class with wide seats and economy rows (2-3-2), little
 * oval windows with the sky going by, overhead bins and seat-belt signs.
 */
export function buildCabin({ kit, i18n }: RoomContext): RoomContent {
  kit.shell({ width: W, depth: D, height: H, floor: carpet('#3a4a6a'), floorTile: 2, wall: 0xf2f0ea, ceiling: 0xf8f8f6, windows: false, lamps: [1, 9], lampColor: 0xfff4e0 }, i18n.t('flightExit'));
  const spots: RoomSpot[] = [];
  const seats: NonNullable<RoomContent['seats']> = [];
  const view = new WindowView();
  const pane = kit.mat(0xffffff, { map: kit.own(view.texture), emissive: 0xffffff, emissiveIntensity: 0.9 });
  pane.emissiveMap = view.texture;
  const frame = kit.mat(0xd8d4cc, { rough: 0.5 });
  // Windows all along both sides (oval-ish: a pane in a rounded frame).
  for (let z = -hd + 3; z < hd - 5; z += 1.0) {
    for (const side of [-1, 1]) {
      const x = side * (hw - 0.03);
      kit.geo(new THREE.CircleGeometry(0.2, 16).scale(0.85, 1.25, 1), x, 1.25, z, pane, side < 0 ? Math.PI / 2 : -Math.PI / 2);
      kit.geo(new THREE.RingGeometry(0.2, 0.27, 16).scale(0.85, 1.25, 1), x - side * 0.005, 1.25, z, frame, side < 0 ? Math.PI / 2 : -Math.PI / 2);
    }
  }
  // Curved ceiling edges and overhead bins over the seat blocks.
  const bins = kit.mat(0xf8f8f6, { rough: 0.4 });
  for (const side of [-1, 1]) {
    kit.box(side * hw - side * 0.9, 2.15, -hd + 2, side * hw, 2.7, hd - 6, bins, false);
    kit.box(side * hw - side * 0.95, 2.1, -hd + 2, side * hw - side * 0.85, 2.15, hd - 6, 0x9fd0e8, false, { emissive: 0x9fd0e8, emissiveIntensity: 0.6 });
  }
  kit.box(-0.9, 2.3, -hd + 2, 0.9, 2.75, 12, bins, false);

  // Front: galley with the crew, and two toilets.
  kit.box(-2.2, 0, hd - 4.2, 2.2, 1.0, hd - 3.6, kit.mat(0xc8ced6, { rough: 0.3, metal: 0.6 }));
  kit.box(-2.2, 1.0, hd - 4.2, 2.2, 2.1, hd - 4.1, kit.mat(0x9aa0a8, { rough: 0.3, metal: 0.6 }), false);
  spots.push({ x: -1, z: hd - 3.2, facing: Math.PI, kind: 'work', who: 'staff' }, { x: 1.2, z: hd - 3.2, facing: Math.PI, kind: 'work', who: 'staff' });
  const toilets = [toilet(kit, -1, hd - 6.5), toilet(kit, 1, hd - 6.5), toilet(kit, -1, -hd + 1.4), toilet(kit, 1, -hd + 1.4)];

  // Business class: wide seats 2-2-2 (rows at the front), then economy 2-3-2.
  const business = kit.mat(0x1d2a44, { rough: 0.8 });
  const economy = kit.mat(0x2f6fd6, { rough: 0.8 });
  const cover = kit.mat(0xf4f4f0, { rough: 0.9 });
  const seatAt = (x: number, z: number, wide: boolean): void => {
    seat(kit, x, z, wide, wide ? business : economy, cover);
    seats.push({ x, z: z + 0.05, facing: 0 });
    spots.push({ x, z: z + 0.05, facing: 0, kind: 'sit', ax: Math.sign(x) * 1.6 || 1.6, az: z + 0.5 });
  };
  for (let z = hd - 10; z > hd - 18; z -= 1.6) for (const x of [-3.0, -2.2, -0.45, 0.45, 2.2, 3.0]) seatAt(x, z, true);
  kit.box(-hw, 0, hd - 18.6, -2.4, 2.2, hd - 18.5, kit.mat(0xe8e4dc, { rough: 0.6 }), false);
  kit.box(2.4, 0, hd - 18.6, hw, 2.2, hd - 18.5, kit.mat(0xe8e4dc, { rough: 0.6 }), false);
  for (let z = hd - 20; z > -hd + 4; z -= 0.92) for (const x of [-3.2, -2.55, -0.7, 0, 0.7, 2.55, 3.2]) seatAt(x, z, false);
  // Back galley.
  kit.box(-2.2, 0, -hd + 2.5, 2.2, 1.0, -hd + 3.1, kit.mat(0xc8ced6, { rough: 0.3, metal: 0.6 }));
  spots.push({ x: 0, z: -hd + 3.6, facing: 0, kind: 'work', who: 'staff' });
  // Places to stretch your legs while cruising: by the galleys and the toilets, looking out of a window.
  for (const [x, z, f] of [[-1.6, hd - 5.2, Math.PI], [1.6, hd - 5.2, Math.PI], [-1.5, -hd + 4.4, 0], [1.5, -hd + 4.4, 0], [-3.2, hd - 8.6, -Math.PI / 2], [3.2, hd - 8.6, Math.PI / 2]] as const) {
    spots.push({ x, z, facing: f, kind: 'stand', ax: x, az: z });
  }
  // Seat-belt and no-smoking signs, and a screen at the front.
  kit.panel(board(i18n.t('flightSeatbelt'), ['💺 ✈️'], '#1d2a44', '#ffd23f', 512, 256), 0, 2.4, hd - 4.25, 1.2, 0.6, 0, 1);
  return {
    spots, visitors: 46, kids: 0.35, lines: ['✈️', '😴', '🍪', '🎧', '☁️', '😊', '🧃'], aisleZ: hd - 5, uniform: [0x1d3f7f, 0x1d3f7f],
    seats, toilets, windowMaterial: pane,
    animate: (dt, altitude) => {
      if (pane.map === view.texture) view.draw(dt, altitude);
    },
    dispose: () => view.dispose(),
  };
}
