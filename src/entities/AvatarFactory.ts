import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { AssetParams, AssetRegistry } from '../core/AssetRegistry';
import { Palette } from '../config/palette';
import { Fabric, characterMaterial } from '../render/CharacterShading';
import { type Bones, LimbSkinner, TorsoShape, addBackpack, addFace, addShoe, avatarBones, leather, mesh, ownMaterial, profile, skinnedTube, strapGeometry } from './AvatarParts';
import { buildDressed } from './ClothesModel';
import { buildJoy } from './JoyModel';
import { type OutfitId, isOutfitId } from './Wardrobe';

/** Colors for the explorer. Full customization UI arrives in Phase 7. */
export interface AvatarLook {
  skin: number;
  hair: number;
  shirt: number;
  pants: number;
  shoes: number;
  backpack: number;
}

export const DEFAULT_LOOK: AvatarLook = {
  skin: Palette.skinTones[2],
  hair: Palette.hair,
  shirt: Palette.shirt,
  pants: Palette.pants,
  shoes: Palette.shoes,
  backpack: Palette.backpack,
};

/**
 * Named pivots the animator drives. A replacement glTF avatar should expose
 * the same node names (or ship its own AnimationClips).
 */
export const AVATAR_PARTS = ['body', 'torso', 'head', 'armL', 'armR', 'elbowL', 'elbowR', 'legL', 'legR', 'kneeL', 'kneeR', 'ankleL', 'ankleR'] as const;

function lookFromParams(params?: AssetParams): AvatarLook {
  const look = { ...DEFAULT_LOOK };
  if (!params) return look;
  for (const key of Object.keys(look) as Array<keyof AvatarLook>) {
    const value = params[key];
    if (typeof value === 'number') look[key] = value;
  }
  return look;
}

/** The explorer's torso: a turned profile [radius, height] (hips, slight waist, chest, sloping shoulders), flattened front to back. */
export const JIMMY_TORSO = new TorsoShape([
  [0, 0], [0.17, 0], [0.19, 0.04], [0.186, 0.12], [0.178, 0.21], [0.19, 0.32], [0.203, 0.4], [0.2, 0.45], [0.17, 0.5], [0.1, 0.535], [0, 0.545],
], 0.62);

/**
 * Trouser legs, sleeves and forearms as skinned tubes over the joint bones (rest pose: legs straight down,
 * arms hanging), with baked shade in the knee and elbow creases.
 */
function skinLimbs(root: THREE.Group, bones: Bones, look: AvatarLook): void {
  const limbs = new LimbSkinner(root, bones);
  const B = limbs.index;
  const at = limbs.at.bind(limbs);
  const add = limbs.add.bind(limbs);
  const denim = ownMaterial(look.pants, Fabric.Denim, 0.9, { vertexColors: true });
  const shirt = ownMaterial(look.shirt, Fabric.Cotton, 0.85, { vertexColors: true });
  const skin = ownMaterial(look.skin, Fabric.Skin, 0.55, { vertexColors: true });
  for (const s of ['L', 'R'] as const) {
    // Trouser leg: hip (tucked into the seat) to just inside the hem; full thigh, slimmer knee, a little calf.
    const hip = at(`leg${s}`, 0.03);
    const ankle = at(`ankle${s}`, 0.05);
    const knee = at(`knee${s}`);
    const kneeU = (hip.y - knee.y) / (hip.y - ankle.y);
    add(
      skinnedTube({
        a: hip, b: ankle, joint: kneeU, blend: 0.07, upper: B[`leg${s}`]!, lower: B[`knee${s}`]!,
        top: { bone: B.body!, until: 0.14, weight: 0.45 }, crease: -1,
        radius: profile([[0, 0.089], [0.25, 0.083], [kneeU - 0.06, 0.074], [kneeU, 0.072], [kneeU + 0.16, 0.075], [1, 0.071]]),
      }),
      denim,
    );
    // Sleeve: from a rounded shoulder cap down to the cuff at the elbow, following the upper arm
    // (the cuff end leans on the forearm).
    const shoulder = at(`arm${s}`, 0.065);
    const elbow = at(`elbow${s}`);
    const sleeveEnd = elbow.clone().add(new THREE.Vector3(0, -0.01, 0));
    const sleeveElbowU = (shoulder.y - elbow.y) / (shoulder.y - sleeveEnd.y);
    add(
      skinnedTube({
        a: shoulder, b: sleeveEnd, joint: sleeveElbowU, blend: 0.04, upper: B[`arm${s}`]!, lower: B[`elbow${s}`]!,
        top: { bone: B.torso!, until: 0.16, weight: 0.15 }, crease: 1, rings: 16,
        radius: profile([[0, 0.0], [0.035, 0.036], [0.09, 0.056], [0.2, 0.067], [0.5, 0.067], [0.85, 0.063], [1, 0.061]]),
      }),
      shirt,
    );
    // Forearm: from inside the sleeve, over the elbow, into the hand.
    const fa = elbow.clone().add(new THREE.Vector3(0, 0.04, 0));
    const fb = elbow.clone().add(new THREE.Vector3(0, -0.215, 0));
    const elbowU = 0.04 / 0.255;
    add(
      skinnedTube({
        a: fa, b: fb, joint: elbowU, blend: 0.1, upper: B[`arm${s}`]!, lower: B[`elbow${s}`]!, crease: 1, rings: 14,
        radius: profile([[0, 0.052], [elbowU, 0.053], [0.45, 0.05], [1, 0.044]]),
      }),
      skin,
    );
  }
  limbs.bind();
}

export function registerAvatarAssets(assets: AssetRegistry): void {
  // (Their own clothes are part of the figure; every other outfit is put together from the wardrobe.)
  const outfit = (params?: AssetParams): OutfitId => (isOutfitId(params?.outfit) ? params.outfit : 'own');
  assets.register('avatar.explorer', (registry, params) => {
    const id = outfit(params);
    return id === 'own' ? buildExplorer(registry, lookFromParams(params)) : buildDressed(registry, 'explorer', id);
  });
  assets.register('avatar.joy', (registry, params) => {
    const id = outfit(params);
    return id === 'own' ? buildJoy(registry) : buildDressed(registry, 'joy', id);
  });
}

/** Jimmy's neck, face and hair; under a hat there's no tuft sticking up. */
export function jimmyHead(a: AssetRegistry, head: THREE.Object3D, underHat = false, look: AvatarLook = DEFAULT_LOOK): void {
  const skin = characterMaterial(look.skin, Fabric.Skin, { roughness: 0.55 });
  head.add(mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.1, 12), skin, 0, -0.14, 0));
  const skull = new THREE.SphereGeometry(0.21, 32, 24);
  skull.scale(1, 1.05, 0.98);
  head.add(mesh(skull, skin));
  // Hair cap, tipped back so the hairline sits high on the forehead (the fringe hangs from it)
  // and the back comes down to the nape.
  const hair = new THREE.SphereGeometry(0.225, 32, 16, 0, Math.PI * 2, 0, Math.PI * 0.55);
  hair.rotateX(-0.6);
  const hairMat = characterMaterial(look.hair, Fabric.Hair, { roughness: 0.5 });
  head.add(mesh(hair, hairMat, 0, 0.02, -0.01));
  // Fringe: locks sweeping across the forehead (instead of a helmet-like edge).
  // Each lock hangs from the hairline and lies along the curve of the forehead, sweeping to one side.
  const lockGeo = new THREE.SphereGeometry(0.042, 14, 10).scale(1, 1.15, 0.42).translate(0, -0.038, 0);
  for (let k = 0; k < 7; k++) {
    const u = k / 6 - 0.5;
    const ang = u * 1.8;
    const r = 0.188 + Math.abs(u) * 0.01;
    const lock = mesh(lockGeo, hairMat, Math.sin(ang) * r, 0.152 - Math.abs(u) * 0.035, Math.cos(ang) * r);
    lock.rotation.set(-0.3 - Math.abs(u) * 0.15, ang, 0.35 - u * 0.25 + (k % 2) * 0.12, 'YXZ');
    lock.scale.set(1, 1 - Math.abs(u) * 0.25, 1);
    head.add(lock);
  }
  // Locks in front of the ears, and fuller hair at the back of the head.
  for (const side of [1, -1] as const) {
    const lock = mesh(new THREE.SphereGeometry(0.04, 12, 8).scale(0.55, 1.5, 0.9), hairMat, side * 0.2, 0.03, 0.06);
    lock.rotation.z = side * 0.12;
    head.add(lock);
  }
  head.add(mesh(new THREE.SphereGeometry(0.222, 28, 10, Math.PI, Math.PI, Math.PI * 0.45, Math.PI * 0.2), hairMat, 0, 0.01, -0.012));
  // A tuft of hair on top that springs about when moving.
  const tuft = new THREE.Group();
  tuft.name = 'tuft';
  tuft.position.set(0.02, 0.215, -0.02);
  if (!underHat) head.add(tuft);
  for (const [x, z, r] of [[0, 0, 0.25], [0.035, -0.03, -0.35], [-0.03, -0.02, 0.6]] as const) {
    const lock = mesh(new THREE.ConeGeometry(0.03, 0.12, 8).translate(0, 0.05, 0), hairMat, x, 0, z);
    lock.rotation.set(-0.5, 0, r);
    tuft.add(lock);
  }
  // A warm brown look.
  addFace(a, head, skin, { iris: 0x7a5232, brow: look.hair, browSize: 0.01, cheek: 0xff9a8a, lips: 0x8a3a3a, lipSize: 0.009 });
}

/**
 * Stylised child explorer (~1.45 m), smooth-shaded: capsule limbs, rounded
 * torso and backpack, a detailed head. Origin at the feet, facing +Z.
 */
function buildExplorer(a: AssetRegistry, look: AvatarLook): THREE.Group {
  // Character materials: skin that lets light through a little, and real fabrics.
  const skin = characterMaterial(look.skin, Fabric.Skin, { roughness: 0.55 });
  const cloth = (color: number): THREE.Material => characterMaterial(color, Fabric.Cotton, { roughness: 0.85 });
  const denim = characterMaterial(look.pants, Fabric.Denim, { roughness: 0.9 });
  const root = new THREE.Group();
  root.name = 'avatar';
  const bones = avatarBones(root);
  const { body, torso, head } = bones;

  for (const s of ['L', 'R'] as const) {
    // A turned-up trouser hem, and the shoe, which rolls from heel to toe while walking. (The trouser legs
    // themselves are skinned tubes, below.)
    bones[`knee${s}`].add(mesh(new THREE.CylinderGeometry(0.079, 0.081, 0.035, 18), denim, 0, -0.2, 0));
    addShoe(bones[`ankle${s}`], look.shoes);
  }
  // The seat of the trousers: just enough to close the gap between the tops of the legs.
  body.add(mesh(new THREE.SphereGeometry(0.17, 24, 12).scale(1, 0.34, 0.62), denim, 0, 0.005, 0));

  // A shaped torso (turned profile, flattened front to back): hips, a slight waist, chest, sloping shoulders.
  torso.add(mesh(JIMMY_TORSO.geometry(), cloth(look.shirt)));
  // Things worn on the shirt lie on its curve (not floating in front of it).
  const onChest = (obj: THREE.Object3D, x: number, y: number, lift: number): THREE.Object3D => JIMMY_TORSO.place(torso, obj, x, y, lift);
  // A breast pocket in a shade of the shirt, with a flap, and a little gold star badge.
  const pocketCol = new THREE.Color(look.shirt).multiplyScalar(0.86).getHex();
  onChest(mesh(new RoundedBoxGeometry(0.075, 0.075, 0.012, 2, 0.005), cloth(pocketCol)), -0.05, 0.3, 0.003);
  onChest(mesh(new RoundedBoxGeometry(0.08, 0.024, 0.016, 2, 0.006), cloth(pocketCol)), -0.05, 0.342, 0.005);
  const star = new THREE.Shape();
  for (let k = 0; k < 10; k++) {
    const r = k % 2 ? 0.011 : 0.025;
    const ang = (k / 10) * Math.PI * 2 + Math.PI / 2;
    if (k === 0) star.moveTo(Math.cos(ang) * r, Math.sin(ang) * r);
    else star.lineTo(Math.cos(ang) * r, Math.sin(ang) * r);
  }
  const starGeo = new THREE.ExtrudeGeometry(star, { depth: 0.006, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.002, bevelSegments: 1 });
  onChest(mesh(starGeo, a.material(0xffc83a, { roughness: 0.3, metalness: 0.5 })), 0.055, 0.34, 0.0);
  // Waistband with a belt buckle.
  torso.add(mesh(new THREE.CylinderGeometry(0.19, 0.193, 0.065, 32).scale(1, 1, 0.64), denim, 0, 0.03, 0));
  onChest(mesh(new RoundedBoxGeometry(0.046, 0.036, 0.01, 2, 0.006), a.material(0xc9ced4, { roughness: 0.35, metalness: 0.8 })), 0, 0.03, 0.004);
  // Collar.
  torso.add(mesh(new THREE.TorusGeometry(0.08, 0.022, 10, 24).rotateX(Math.PI / 2), cloth(0xf4f4f0), 0, 0.5, 0));

  for (const side of [1, -1] as const) {
    // (The sleeve, with the round of the shoulder, and the forearm are skinned tubes, below.)
    const elbow = side > 0 ? bones.elbowL : bones.elbowR;
    // A soft mitten hand with a thumb, and the rolled-up sleeve cuff.
    elbow.add(mesh(new THREE.SphereGeometry(1, 20, 14).scale(0.04, 0.056, 0.029), skin, 0, -0.247, 0.004));
    elbow.add(mesh(new THREE.TorusGeometry(0.063, 0.013, 10, 24).rotateX(Math.PI / 2), cloth(look.shirt), 0, 0.005, 0));
    const thumb = mesh(new THREE.CapsuleGeometry(0.014, 0.034, 4, 10), skin, -side * 0.03, -0.228, 0.022);
    thumb.rotation.set(0.45, 0, side * 0.55);
    elbow.add(thumb);
  }

  // The backpack: the explorer's signature.
  addBackpack(a, torso, { bag: look.backpack, flap: 0x8a5a36, ties: 0x5a3a22, mat: 0x3f8f6a });
  // Shoulder straps: bands lying on the chest, over the shoulder and down the back into the pack,
  // with a small slider buckle.
  for (const side of [1, -1] as const) {
    torso.add(mesh(strapGeometry(JIMMY_TORSO, side * 0.118, 0.042), leather(0x8a5a36)));
    onChest(mesh(new RoundedBoxGeometry(0.048, 0.02, 0.008, 2, 0.004), a.material(0xc9ced4, { roughness: 0.35, metalness: 0.8 })), side * 0.118, 0.3, 0.012);
  }

  jimmyHead(a, head, false, look);

  skinLimbs(root, bones, look);
  return root;
}
