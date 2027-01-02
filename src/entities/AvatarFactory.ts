import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { AssetParams, AssetRegistry } from '../core/AssetRegistry';
import { Palette } from '../config/palette';
import { Fabric, characterMaterial } from '../render/CharacterShading';
import { type Bones, HEAD, LimbSkinner, TorsoShape, addBackpack, addCollar, addFace, addHand, addShoe, avatarBones, cuffGeometry, leather, mesh, ownMaterial, profile, seatGeometry, skinnedTube, strapGeometry, HIP, hipShift } from './AvatarParts';
import { HAIRLINE, type HeadShape, byAzimuth, hairShell, lock, onHead } from './BodyShapes';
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
        top: { bone: B.body!, until: 0.14, weight: 0.45 }, crease: -1, folds: 1, rings: 34, shift: hipShift(s === 'L'),
        radius: profile([[0, 0.088], [0.06, HIP], [0.12, HIP], [0.34, 0.084], [kneeU - 0.06, 0.073], [kneeU, 0.071], [kneeU + 0.16, 0.074], [0.9, 0.069], [1, 0.072]]),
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
        top: { bone: B.torso!, until: 0.16, weight: 0.15 }, crease: 1, rings: 24, folds: 0.8,
        shift: (u) => (s === 'L' ? -1 : 1) * 0.03 * (1 - THREE.MathUtils.smoothstep(u, 0, 0.42)),
        radius: profile([[0, 0.0], [0.035, 0.038], [0.09, 0.057], [0.2, 0.066], [0.5, 0.065], [0.85, 0.063], [1, 0.064]]),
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
        radius: profile([[0, 0.049], [elbowU, 0.049], [0.42, 0.049], [0.8, 0.034], [0.92, 0.0285], [1, 0.017]]),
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

/** Jimmy: a round boy's face, broad cheeks and a button nose. */
const JIMMY_HEAD: HeadShape = { jaw: 0.55, cheeks: 1.05, nose: 0.82, young: 0.9 };

/** Jimmy's neck, face and hair; under a hat there's no tuft sticking up. */
export function jimmyHead(head: THREE.Object3D, underHat = false, look: AvatarLook = DEFAULT_LOOK): void {
  addFace(head, {
    shape: JIMMY_HEAD, skin: look.skin, iris: 0x5d3616, brow: new THREE.Color(look.hair).multiplyScalar(0.8).getHex(), lips: 0xb0604f, blush: 0.95, freckles: 0.75,
    paint: [1.35, 0.5, 0.35, 0.25], lashes: 0.06, lashColor: 0x2a1a12, smile: 0.85,
  });
  const hair = characterMaterial(look.hair, Fabric.Hair, { roughness: 0.5 });
  const parts: THREE.BufferGeometry[] = [];
  const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
  const on = (pts: ReadonlyArray<readonly [number, number, number, number]>, width: number, thick: number): void => {
    parts.push(lock(pts.map(([x, y, z, lift]) => onHead(JIMMY_HEAD, V(x, y, z), lift)), width, thick, { steps: 14, sides: 10, tip: 0.04 }));
  };
  const flat = underHat ? 0.55 : 1;
  parts.push(hairShell(JIMMY_HEAD, {
    edge: byAzimuth(HAIRLINE), rows: 26, cols: 110,
    lift: (az, t) => flat * (0.085 + 0.02 * Math.sin(az * 11 + t * 3) * Math.sin(Math.PI * t) + 0.008 * Math.sin(az * 31 + t * 5)),
  }));
  // The crown whirls out in locks over the sides and the back.
  if (!underHat) {
    for (let ring = 0; ring < 3; ring++) {
      const n = [9, 13, 15][ring]!;
      for (let i = 0; i < n; i++) {
        const az = ((i + ring * 0.37) / n) * Math.PI * 2;
        const front = Math.cos(az) > 0.45;
        if (front && ring > 0) continue;
        const wild = ((i * 7 + ring * 3) % 5) / 5;
        const dir = (pol: number, turn: number): [number, number, number] => [Math.sin(pol) * Math.sin(az + turn), Math.cos(pol), Math.sin(pol) * Math.cos(az + turn) - 0.12 * Math.cos(pol)];
        const p0 = [0.12, 0.62, 1.05][ring]!;
        const reach = 0.78 + wild * 0.2;
        on([[...dir(p0, 0), 0.07], [...dir(p0 + reach * 0.35, 0.16), 0.15 + wild * 0.03], [...dir(p0 + reach * 0.7, 0.3), 0.13], [...dir(p0 + reach, 0.42), 0.05 + wild * 0.05]], 0.3, 0.13);
      }
    }
  }
  // The fringe sweeps over the forehead to one side, every lock a little its own way.
  for (let k = 0; k < 9; k++) {
    const u = k / 8 - 0.5;
    const end = 0.5 + 0.07 * ((k * 3) % 4 === 1 ? 1 : 0) - 0.02 * (k % 2);
    on([[0.2 + u * 0.3, 0.98, 0.3, 0.06 * flat], [u * 0.95 + 0.14, 0.86, 0.62, 0.16 * flat], [u * 1.35 + 0.05, 0.7, 0.8, 0.13 * flat], [u * 1.55 - 0.08, end, 0.88, 0.05]], 0.27, 0.12 * flat);
  }
  for (const side of [1, -1]) {
    on([[side * 0.82, 0.55, 0.42, 0.08], [side * 0.93, 0.25, 0.3, 0.085], [side * 0.97, 0.0, 0.22, 0.05], [side * 0.97, -0.16, 0.2, 0.012]], 0.24, 0.1);
  }
  const all = mergeGeometries(parts, false)!;
  parts.forEach((g) => g.dispose());
  head.add(mesh(all.scale(HEAD, HEAD, HEAD), hair));
  if (underHat) return;
  // A tuft of hair on top that springs about when moving.
  const tuft = new THREE.Group();
  tuft.name = 'tuft';
  tuft.position.set(0.012, 0.222, -0.03);
  head.add(tuft);
  const tips = ([[0.0, 0.1, -0.05], [0.05, 0.085, -0.02], [-0.045, 0.09, -0.035], [0.022, 0.07, 0.035], [-0.02, 0.07, -0.085]] as const).map(([x, y, z]) =>
    lock([V(x * 0.1, -0.02, z * 0.1), V(x * 0.3, y * 0.45, z * 0.15), V(x * 0.75, y * 0.85, z * 0.6), V(x * 1.35, y, z * 1.3)], 0.05, 0.03, { steps: 12, sides: 9, center: V(0, -0.1, 0.2) }));
  tuft.add(mesh(mergeGeometries(tips, false)!, hair));
  tips.forEach((g) => g.dispose());
}

/**
 * Stylised child explorer (~1.45 m), smooth-shaded: capsule limbs, rounded
 * torso and backpack, a detailed head. Origin at the feet, facing +Z.
 */
function buildExplorer(a: AssetRegistry, look: AvatarLook): THREE.Group {
  // Character materials: skin that lets light through a little, and real fabrics.
  const skin = characterMaterial(look.skin, Fabric.Skin, { roughness: 0.55 });
  const cloth = (color: number): THREE.MeshStandardMaterial => characterMaterial(color, Fabric.Cotton, { roughness: 0.85 });
  const denim = characterMaterial(look.pants, Fabric.Denim, { roughness: 0.9 });
  const root = new THREE.Group();
  root.name = 'avatar';
  const bones = avatarBones(root);
  const { body, torso, head } = bones;

  for (const s of ['L', 'R'] as const) {
    // A turned-up trouser hem, and the shoe, which rolls from heel to toe while walking. (The trouser legs
    // themselves are skinned tubes, below.)
    bones[`knee${s}`].add(mesh(cuffGeometry(0.076, 0.036), denim, 0, -0.2, 0));
    addShoe(bones[`ankle${s}`], look.shoes);
  }
  // The seat of the trousers: just enough to close the gap between the tops of the legs.
  body.add(mesh(seatGeometry(), denim));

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
  torso.add(mesh(new THREE.CylinderGeometry(0.196, 0.196, 0.065, 48).scale(1, 1, 0.645), denim, 0, 0.03, 0));
  onChest(mesh(new RoundedBoxGeometry(0.046, 0.036, 0.01, 2, 0.006), a.material(0xc9ced4, { roughness: 0.35, metalness: 0.8 })), 0, 0.03, 0.008);
  // Belt loops, and a white collar with the top of a placket and two buttons below it.
  for (const x of [-0.135, -0.07, 0.07, 0.135]) onChest(mesh(new RoundedBoxGeometry(0.014, 0.066, 0.01, 2, 0.004), denim), x, 0.03, 0.008);
  addCollar(torso, JIMMY_TORSO, cloth(0xf4f4f0));
  onChest(mesh(new RoundedBoxGeometry(0.034, 0.115, 0.008, 2, 0.003), cloth(pocketCol)), 0, 0.425, 0.002);
  for (const y of [0.395, 0.445]) onChest(mesh(new THREE.CylinderGeometry(0.0075, 0.0075, 0.005, 16).rotateX(Math.PI / 2), a.material(0xf4f0e4, { roughness: 0.35 })), 0, y, 0.008);

  for (const side of [1, -1] as const) {
    // (The sleeve, with the round of the shoulder, and the forearm are skinned tubes, below.)
    const elbow = side > 0 ? bones.elbowL : bones.elbowR;
    // A hand with a thumb, and the rolled-up sleeve cuff.
    addHand(elbow, side, skin);
    elbow.add(mesh(new THREE.TorusGeometry(0.063, 0.013, 10, 24).rotateX(Math.PI / 2), cloth(look.shirt), 0, 0.005, 0));
  }

  // The backpack: the explorer's signature.
  addBackpack(a, torso, { bag: look.backpack, flap: 0x8a5a36, ties: 0x5a3a22, mat: 0x3f8f6a });
  // Shoulder straps: bands lying on the chest, over the shoulder and down the back into the pack,
  // with a small slider buckle.
  for (const side of [1, -1] as const) {
    torso.add(mesh(strapGeometry(JIMMY_TORSO, side * 0.118, 0.042), leather(0x8a5a36)));
    onChest(mesh(new RoundedBoxGeometry(0.048, 0.02, 0.008, 2, 0.004), a.material(0xc9ced4, { roughness: 0.35, metalness: 0.8 })), side * 0.118, 0.3, 0.012);
  }

  jimmyHead(head, false, look);

  skinLimbs(root, bones, look);
  return root;
}
