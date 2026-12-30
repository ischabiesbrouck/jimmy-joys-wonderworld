import * as THREE from 'three';
import { el } from '../../ui/dom';

/** 83.24 → "1:23,2" (tenths only when asked for). */
export function clock(seconds: number, tenths = false): string {
  const s = Math.max(0, seconds);
  const whole = Math.floor(s + (tenths ? 0.0001 : 0));
  const text = `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
  return tenths ? `${text}${document.documentElement.lang === 'nl' ? ',' : '.'}${Math.floor((s - whole) * 10 + 0.001)}` : text;
}

/** One figure on the card: what it is, how much, and whether it needs attention. */
export type Cell = readonly [label: string, value: string, low?: boolean];

let open = 0;

/**
 * What a race, a small game or a task has to tell while it's going on: a few
 * figures in a row at the top of the screen, and now and then a word in the middle.
 */
export class PlayCard {
  private readonly root: HTMLElement;
  private readonly pop: HTMLElement;
  private readonly parent: HTMLElement;
  private text = '';
  private up = false;

  constructor(parent: HTMLElement) {
    this.parent = parent;
    this.root = el('div', 'play-card', parent);
    this.root.hidden = true;
    this.pop = el('div', 'hero-pop play-pop', parent);
    this.pop.setAttribute('role', 'status');
    this.pop.hidden = true;
  }

  show(cells: readonly Cell[]): void {
    this.toggle(true);
    const text = cells.map((c) => c.join('|')).join('/');
    if (text === this.text) return;
    this.text = text;
    while (this.root.children.length > cells.length) this.root.lastElementChild!.remove();
    cells.forEach(([label, value, low], i) => {
      let cell = this.root.children[i] as HTMLElement | undefined;
      if (!cell) {
        cell = el('div', 'play-card__cell', this.root);
        el('span', '', cell);
        el('b', '', cell);
      }
      cell.firstElementChild!.textContent = label;
      cell.lastElementChild!.textContent = value;
      cell.classList.toggle('is-low', low === true);
    });
  }

  hide(): void {
    this.toggle(false);
  }

  /** A word in the middle of the screen, for a second and a half. */
  shout(text: string): void {
    this.pop.textContent = text;
    this.pop.hidden = false;
    this.pop.classList.remove('is-in');
    void this.pop.offsetWidth;
    this.pop.classList.add('is-in');
  }

  dispose(): void {
    this.hide();
    this.root.remove();
    this.pop.remove();
  }

  private toggle(on: boolean): void {
    if (on === this.up) return;
    this.up = on;
    open += on ? 1 : -1;
    this.root.hidden = !on;
    this.parent.classList.toggle('has-play-card', open > 0);
  }
}

/** The golden beam that shows where to go. */
export class Beam {
  readonly mesh: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial>;
  private time = 0;

  constructor(scene: THREE.Object3D, height = 9, radius = 0.6) {
    this.mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.6, radius, height, 16, 1, true).translate(0, height / 2, 0),
      new THREE.MeshBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  show(x: number, y: number, z: number, wide = 1): void {
    this.mesh.visible = true;
    this.mesh.position.set(x, y, z);
    this.mesh.scale.set(wide, 1, wide);
  }

  hide(): void {
    this.mesh.visible = false;
  }

  update(dt: number): void {
    if (!this.mesh.visible) return;
    this.time += dt;
    this.mesh.rotation.y += dt * 0.5;
    this.mesh.material.opacity = 0.17 + Math.sin(this.time * 3) * 0.06;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
