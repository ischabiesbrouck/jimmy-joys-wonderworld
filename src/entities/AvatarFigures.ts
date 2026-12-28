import * as THREE from 'three';
import { AssetRegistry } from '../core/AssetRegistry';
import { AVATAR_PARTS } from './AvatarFactory';
import type { OutfitId } from './Wardrobe';

/** The figures you can play as. */
export const FIGURES = ['explorer', 'joy'] as const;
export type FigureId = (typeof FIGURES)[number];

export const isFigureId = (v: unknown): v is FigureId => (FIGURES as readonly unknown[]).includes(v);

/** Clothes kept ready to change into again. */
const KEEP = 4;

interface Figure {
  /** Everything visible, with the joint (or the root, null) it hangs on. */
  parts: Array<{ object: THREE.Object3D; joint: string | null }>;
  /** Rest place of each joint. */
  rest: Map<string, THREE.Vector3>;
}

/**
 * One set of joints that can wear either figure, in any outfit. Only what you see changes: the joints stay, so whatever hangs on
 * them (glider, jetpack, lightsaber, something in the hand) and the movement going on carry straight on.
 */
export class AvatarFigures {
  /** The avatar in the scene. */
  readonly root: THREE.Object3D;
  private readonly assets: AssetRegistry;
  private readonly joints = new Map<string, THREE.Object3D>();
  private readonly figures = new Map<string, Figure>();
  private who: FigureId;
  private wears: OutfitId;

  constructor(assets: AssetRegistry, first: FigureId = 'explorer', outfit: OutfitId = 'own') {
    this.assets = assets;
    this.who = first;
    this.wears = outfit;
    this.root = assets.create(`avatar.${first}`, { outfit });
    for (const name of AVATAR_PARTS) this.joints.set(name, this.root.getObjectByName(name)!);
    this.figures.set(this.key, this.collect(this.root));
  }

  get current(): FigureId {
    return this.who;
  }

  get outfit(): OutfitId {
    return this.wears;
  }

  private get key(): string {
    return `${this.who}/${this.wears}`;
  }

  /** Change into a figure and an outfit (made the first time they're worn). */
  wear(id: FigureId, outfit: OutfitId = this.wears): void {
    if (id === this.who && outfit === this.wears) return;
    const before = this.figures.get(this.key)!;
    this.who = id;
    this.wears = outfit;
    const next = this.figures.get(this.key) ?? this.build(id, outfit);
    for (const { object } of before.parts) object.removeFromParent();
    for (const [name, at] of next.rest) {
      // (The body's height is the animator's: crouching, bobbing.)
      if (name !== 'body') this.joints.get(name)!.position.copy(at);
    }
    for (const { object, joint } of next.parts) (joint === null ? this.root : this.joints.get(joint)!).add(object);
    // Last worn goes to the back; the clothes at the front haven't been worn for longest.
    this.figures.delete(this.key);
    this.figures.set(this.key, next);
    for (const [key, old] of this.figures) {
      if (this.figures.size <= KEEP) break;
      for (const { object } of old.parts) AssetRegistry.disposeGeometries(object);
      this.figures.delete(key);
    }
  }

  dispose(): void {
    // What's worn is part of the avatar; the other one hangs nowhere.
    for (const figure of this.figures.values()) for (const { object } of figure.parts) AssetRegistry.disposeGeometries(object);
  }

  private build(id: FigureId, outfit: OutfitId): Figure {
    const own = this.assets.create(`avatar.${id}`, { outfit });
    const figure = this.collect(own);
    // Its tubes bend over the shared joints from now on (keeping their own rest pose).
    const shared = new Map<THREE.Skeleton, THREE.Skeleton>();
    for (const { object } of figure.parts) {
      // Drawn wherever the avatar is drawn (indoors too).
      object.traverse((o) => (o.layers.mask = this.root.layers.mask));
      if (!(object instanceof THREE.SkinnedMesh)) continue;
      let skeleton = shared.get(object.skeleton);
      if (!skeleton) {
        skeleton = new THREE.Skeleton(object.skeleton.bones.map((b) => this.joints.get(b.name) as THREE.Bone), object.skeleton.boneInverses);
        shared.set(object.skeleton, skeleton);
      }
      object.bind(skeleton, object.bindMatrix);
    }
    this.figures.set(this.key, figure);
    return figure;
  }

  private collect(root: THREE.Object3D): Figure {
    const parts: Figure['parts'] = [];
    const rest: Figure['rest'] = new Map();
    const joints = new Set<string>(AVATAR_PARTS);
    root.traverse((o) => {
      const isJoint = joints.has(o.name);
      if (isJoint) rest.set(o.name, o.position.clone());
      if (o !== root && !isJoint) return;
      for (const c of o.children) if (!joints.has(c.name)) parts.push({ object: c, joint: o === root ? null : o.name });
    });
    return { parts, rest };
  }
}
