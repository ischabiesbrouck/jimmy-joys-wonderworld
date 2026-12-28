import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { JobId } from '../config/jobs';

const mat = (color: number, roughness = 0.8, metalness = 0): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color, roughness, metalness });

function mesh(g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const out = new THREE.Mesh(g, m);
  out.position.set(x, y, z);
  out.castShadow = true;
  out.receiveShadow = true;
  return out;
}

/** A newspaper, rolled up with a rubber band (lying along X). */
export function newspaper(): THREE.Group {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.3, 18).rotateZ(Math.PI / 2), mat(0xeeebe2, 0.95)));
  const ink = mat(0x8b8a86, 0.95);
  for (const x of [-0.115, -0.09, 0.07, 0.095, 0.12]) g.add(mesh(new THREE.CylinderGeometry(0.0365, 0.0365, 0.008, 18, 1, true).rotateZ(Math.PI / 2), ink, x));
  g.add(mesh(new THREE.TorusGeometry(0.0375, 0.0035, 6, 20).rotateY(Math.PI / 2), mat(0xc0392b, 0.5)));
  return g;
}

/** What you carry in your hand on the job (hanging from the palm). */
export function jobTool(id: JobId): THREE.Group {
  const g = new THREE.Group();
  if (id === 'post') {
    const p = newspaper();
    p.position.y = 0.02;
    g.add(p);
  } else if (id === 'baker') {
    const paper = mat(0xc89d6a, 0.95);
    const bag = new THREE.CylinderGeometry(0.115, 0.095, 0.24, 4, 1, true).rotateY(Math.PI / 4).scale(1, 1, 0.66);
    paper.side = THREE.DoubleSide;
    g.add(mesh(bag, paper, 0, -0.16, 0), mesh(new THREE.BoxGeometry(0.13, 0.004, 0.09), paper, 0, -0.278, 0));
    const crust = mat(0xc07f3a, 0.75);
    for (const [x, z, t] of [[-0.035, 0.01, 0.12], [0.02, -0.015, -0.05], [0.045, 0.02, -0.2]] as const) {
      const b = mesh(new THREE.CapsuleGeometry(0.026, 0.27, 6, 12), crust, x, -0.09, z);
      b.rotation.z = t;
      g.add(b);
    }
    for (const x of [-0.05, 0.05]) g.add(mesh(new THREE.TorusGeometry(0.03, 0.004, 6, 14, Math.PI), paper, x * 0.5, -0.04, x > 0 ? 0.06 : -0.06));
  } else if (id === 'garden') {
    const tin = mat(0x3f7d5a, 0.42, 0.35);
    g.add(mesh(new THREE.CylinderGeometry(0.095, 0.105, 0.19, 28), tin, 0, -0.18, 0));
    g.add(mesh(new THREE.TorusGeometry(0.1, 0.006, 8, 30).rotateX(Math.PI / 2), tin, 0, -0.085, 0));
    g.add(mesh(new THREE.TorusGeometry(0.075, 0.009, 8, 24, Math.PI).rotateY(Math.PI / 2), tin, 0, -0.085, 0));
    const spout = mesh(new THREE.CylinderGeometry(0.014, 0.024, 0.26, 14), tin, 0, -0.13, 0.17);
    spout.rotation.x = 0.85;
    g.add(spout);
    const rose = mesh(new THREE.CylinderGeometry(0.04, 0.016, 0.045, 18), tin, 0, -0.035, 0.275);
    rose.rotation.x = 0.85;
    g.add(rose);
  } else {
    // A litter picker: a grip, a long stick and two claws.
    g.add(mesh(new RoundedBoxGeometry(0.03, 0.09, 0.045, 2, 0.01), mat(0x2f6f3f, 0.6)));
    const stick = mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.42, 10), mat(0xc3c9ce, 0.35, 0.7), 0, -0.2, 0.09);
    stick.rotation.x = -0.4;
    g.add(stick);
    for (const s of [-1, 1]) {
      const claw = mesh(new RoundedBoxGeometry(0.012, 0.08, 0.03, 2, 0.004), mat(0xe07a26, 0.6), s * 0.016, -0.42, 0.185);
      claw.rotation.set(-0.4, 0, s * 0.16);
      g.add(claw);
    }
  }
  return g;
}

/** A pot of flowers that hang their heads, until somebody waters them. */
export class ThirstyPot {
  readonly root = new THREE.Group();
  private readonly flowers: Array<{ stem: THREE.Group; lean: number }> = [];
  private readonly tints: Array<{ m: THREE.MeshStandardMaterial; dry: THREE.Color; fresh: THREE.Color }> = [];
  private readonly soil: THREE.MeshStandardMaterial;

  constructor(seed: number) {
    const clay = mat(0xb4613c, 0.9);
    const line = [[0.0, 0], [0.2, 0], [0.215, 0.02], [0.275, 0.34], [0.315, 0.345], [0.32, 0.41], [0.285, 0.415], [0.27, 0.37]].map(([x, y]) => new THREE.Vector2(x, y));
    this.root.add(mesh(new THREE.LatheGeometry(line, 36), clay));
    this.soil = mat(0x8a6a4a, 1);
    this.root.add(mesh(new THREE.CircleGeometry(0.275, 28).rotateX(-Math.PI / 2), this.soil, 0, 0.375, 0));
    const petal = this.tint([0xe2574c, 0xf0b429, 0xd76a9c, 0x7a6fd0][seed % 4] ?? 0xe2574c, 0x9b7a58);
    const heart = this.tint(0xf7d35c, 0x7c5f3c);
    const green = this.tint(0x4d8b3b, 0x93854c);
    const leafG = new THREE.SphereGeometry(0.045, 10, 8).scale(1, 0.18, 0.42).translate(0.05, 0, 0);
    const petalG = new THREE.SphereGeometry(0.034, 10, 8).scale(1, 0.3, 0.62).translate(0.042, 0, 0);
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4 + seed;
      const r = 0.05 + 0.17 * Math.sqrt(i / 9);
      const h = 0.24 + ((i * 37 + seed * 11) % 10) * 0.013;
      const foot = new THREE.Group();
      foot.position.set(Math.cos(a) * r, 0.37, Math.sin(a) * r);
      foot.rotation.y = -a;
      const stem = new THREE.Group();
      stem.add(mesh(new THREE.CylinderGeometry(0.006, 0.008, h, 7).translate(0, h / 2, 0), green));
      for (let k = 0; k < 3; k++) {
        const leaf = mesh(leafG, green, 0, h * (0.2 + k * 0.2), 0);
        leaf.rotation.set(0, k * 2.2 + i, 0.5);
        stem.add(leaf);
      }
      const head = new THREE.Group();
      head.position.y = h;
      for (let k = 0; k < 8; k++) {
        const p = mesh(petalG, petal);
        p.rotation.set(0, (k / 8) * Math.PI * 2, 0.22);
        head.add(p);
      }
      head.add(mesh(new THREE.SphereGeometry(0.022, 12, 8).scale(1, 0.6, 1), heart, 0, 0.008, 0));
      stem.add(head);
      foot.add(stem);
      this.root.add(foot);
      this.flowers.push({ stem, lean: 0.12 + r * 0.9 });
    }
    this.freshen(0);
  }

  private tint(fresh: number, dry: number): THREE.MeshStandardMaterial {
    const m = mat(fresh, 0.75);
    m.side = THREE.DoubleSide;
    this.tints.push({ m, fresh: new THREE.Color(fresh), dry: new THREE.Color(dry) });
    return m;
  }

  /** 0 = parched, 1 = in full bloom. */
  freshen(k: number): void {
    const e = k * k * (3 - 2 * k);
    for (const { m, dry, fresh } of this.tints) m.color.lerpColors(dry, fresh, e);
    this.soil.color.setHex(0x8a6a4a).lerp(new THREE.Color(0x3f2c1d), Math.min(1, k * 2));
    // Dry stems hang over the edge.
    for (const { stem, lean } of this.flowers) stem.rotation.z = -(lean + (1 - e) * 1.25);
  }
}

/** Something that doesn't belong on the pavement. */
export function litter(kind: number): THREE.Group {
  const g = new THREE.Group();
  switch (kind % 5) {
    case 0: {
      // A can, a bit dented.
      const can = mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.15, 20).rotateZ(Math.PI / 2), mat(0xc63a34, 0.35, 0.5), 0, 0.045, 0);
      g.add(can, mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.152, 20).rotateZ(Math.PI / 2), mat(0xc9ced4, 0.3, 0.8), 0, 0.045, 0));
      break;
    }
    case 1: {
      const paper = new THREE.IcosahedronGeometry(0.085, 2);
      const p = paper.getAttribute('position');
      for (let i = 0; i < p.count; i++) {
        const k = 0.86 + 0.2 * Math.abs(Math.sin(p.getX(i) * 91 + p.getY(i) * 57 + p.getZ(i) * 73));
        p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
      }
      paper.computeVertexNormals();
      const m = mat(0xf1efe8, 0.95);
      m.flatShading = true;
      g.add(mesh(paper, m, 0, 0.075, 0));
      break;
    }
    case 2: {
      // A banana peel: four flaps and the stalk.
      const peel = mat(0xe8c33d, 0.7);
      for (let i = 0; i < 4; i++) {
        const flap = mesh(new THREE.SphereGeometry(0.09, 12, 8).scale(1, 0.12, 0.3).translate(0.075, 0, 0), peel, 0, 0.025, 0);
        flap.rotation.set(0, (i / 4) * Math.PI * 2 + 0.3, -0.12);
        g.add(flap);
      }
      g.add(mesh(new THREE.CylinderGeometry(0.012, 0.022, 0.07, 10), mat(0x7a5a26), 0, 0.06, 0));
      break;
    }
    case 3: {
      // A paper cup on its side, with its straw.
      g.add(mesh(new THREE.CylinderGeometry(0.052, 0.04, 0.14, 20).rotateZ(Math.PI / 2), mat(0x3b7f9e, 0.8), 0, 0.05, 0));
      g.add(mesh(new THREE.CylinderGeometry(0.056, 0.056, 0.014, 20).rotateZ(Math.PI / 2), mat(0xf4f2ec, 0.6), -0.072, 0.05, 0));
      const straw = mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.12, 8).rotateZ(Math.PI / 2), mat(0xd5483f, 0.6), -0.13, 0.055, 0.01);
      g.add(straw);
      break;
    }
    default: {
      // A plastic bottle.
      const pet = mat(0x9fd0e2, 0.15);
      pet.transparent = true;
      pet.opacity = 0.7;
      const line = [[0, 0], [0.04, 0.004], [0.042, 0.15], [0.036, 0.17], [0.015, 0.21], [0.014, 0.23]].map(([x, y]) => new THREE.Vector2(x, y));
      const b = mesh(new THREE.LatheGeometry(line, 20).rotateZ(Math.PI / 2), pet, 0.1, 0.042, 0);
      g.add(b, mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.022, 14).rotateZ(Math.PI / 2), mat(0x2f6fb0, 0.5), -0.135, 0.042, 0));
    }
  }
  return g;
}

export function disposeModel(g: THREE.Object3D): void {
  g.traverse((o) => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    (m.material as THREE.Material | undefined)?.dispose();
  });
  g.removeFromParent();
}
