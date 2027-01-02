import * as THREE from 'three';
import { MocapLibrary } from '../MocapLibrary';
import { withNpcBones } from './NpcBones';
import { npcMaterial } from './NpcMaterial';
import { HAIR_STYLES, HIP_Y, LEG_X, NECK_Y, SHIN, SHOULDER_X, SHOULDER_Y, SOLE, THIGH, UPPER_ARM, WAIST_Y, npcParts } from './NpcModel';
import type { Gesture } from './Gestures';
import { J, NpcMotion, fract, personality } from './NpcMotion';
import { Umbrellas } from './Umbrellas';

/** What's on a top. (A flannel check and a plain shirt have buttons and a collar.) */
export const Print = { None: 0, Stripes: 1, Band: 2, Check: 3, Dots: 4, Picture: 5, Sleeves: 6, Shirt: 7, Halves: 8 } as const;
/** Colour of the eyes. */
export const Iris = { Brown: 0, Hazel: 1, Blue: 2, Green: 3, Grey: 4 } as const;

/** Per-person colors (one per body region), size and style. */
export interface NpcLook {
  skin: THREE.Color;
  top: THREE.Color;
  bottom: THREE.Color;
  shoes: THREE.Color;
  hair: THREE.Color;
  /** 1 = adult, ~0.65 = child. */
  scale: number;
  /** Hair style index (0..HAIR_STYLES-1). */
  hairStyle?: number;
  /** Body width (0.9 slim … 1.2 sturdy). */
  build?: number;
  skirt?: boolean;
  glasses?: boolean;
  /** A priest: a long cassock and a clerical collar. */
  robe?: boolean;
  collar?: boolean;
  /** A long dress (a robe without buttons). */
  gown?: boolean;
  /** A monk's or sister's habit: the colour of the hood and scapular (or veil) over the robe. */
  habit?: THREE.Color;
  /** A white knotted cord instead of the scapular (Franciscans). */
  cord?: boolean;
  /** A sister: a veil instead of hair and hood. */
  veil?: boolean;
  /** A priest at Mass: the colour of the chasuble. */
  chasuble?: THREE.Color;
  /** Long sleeves (left out: about half of the people wear them). */
  longSleeves?: boolean;
  /** The print on the top (see Print), and the second colour: of the print, a hat, a scarf, a rucksack. */
  print?: number;
  accent?: THREE.Color;
  /** An open jacket in this colour over the top; a hood with cords; a scarf; a rucksack. */
  jacket?: THREE.Color;
  hoodie?: boolean;
  scarf?: boolean;
  pack?: boolean;
  /** The face: a beard, or stubble (0..3); freckles; lines of age (0..3); coloured lips; eyes (see Iris). */
  beard?: boolean;
  stubble?: number;
  freckles?: boolean;
  age?: number;
  lips?: boolean;
  iris?: number;
}

/** Blend weights for the animation layers; all 0..1 except `phase` and the angles. */
export interface NpcPose {
  /** Walk cycle phase (radians). */
  phase: number;
  /** How much of a stride: 0 standing … 1 walking … 1.6 jogging. */
  stride: number;
  sit: number;
  wave: number;
  photo: number;
  talk: number;
  /** 0..1: knocked over (lying on the back, cartoon style). */
  fall: number;
  /** 0..1: riding a bike (seated, pedalling with `phase`). */
  ride: number;
  /** Seconds, for idle motion. */
  time: number;
  /** Head turn (radians, + = to the left) and nod (+ = looking down). */
  headYaw?: number;
  headPitch?: number;
  /** 0 open … 1 closed eyes; 0 closed … 1 open mouth. */
  blink?: number;
  mouth?: number;
  /** Older people stoop a little and walk more stiffly (0..1). */
  stoop?: number;
  /** 0..1: dancing (bouncing knees, swaying hips, arms pumping). */
  dance?: number;
  /** 0..1: clapping the hands. */
  clap?: number;
  /** 0 none … 1 an open umbrella in the left hand. */
  umbrella?: number;
  /** 0..1: hands folded in prayer; arms opened in prayer (the priest); on the knees. */
  pray?: number;
  orans?: number;
  kneel?: number;
  /** Something they do with their hands (see Gestures): what, how much of it (0..1) and since when (s). */
  act?: Gesture | null;
  actW?: number;
  actT?: number;
  /** Off the ground, skipping or jumping for joy (m, for an adult). */
  hop?: number;
  /** Sideways lean around the feet (radians; cyclists leaning into a turn). */
  lean?: number;
}

/** How high the kneeling board of a pew is (m). */
const KNEELER = 0.2;
const GOLD = new THREE.Color(0xd9ab3c);
const PHONE = 0x22262d;
const CUP = 0x9a6a45;

/** A color as one number: 8 bits per channel, square-root coded so dark clothes keep their shade. */
function pack(c: THREE.Color): number {
  const b = (v: number): number => Math.round(Math.sqrt(Math.min(1, Math.max(0, v))) * 255);
  return b(c.r) * 65536 + b(c.g) * 256 + b(c.b);
}

/** From here on (m, for an adult) people are drawn with fewer triangles. */
const NEAR = 13;
/** Where the camera was last time people were drawn. */
const viewer = new THREE.Vector3();
const around = new THREE.Vector3();
const CORD_WHITE = new THREE.Color(0xe9e4d8);

/** One instanced part (e.g. all legs). */
interface Part {
  mesh: THREE.InstancedMesh;
  colors: THREE.InstancedBufferAttribute;
  misc: THREE.InstancedBufferAttribute;
  style: THREE.InstancedBufferAttribute;
  /** The second bone's matrix rows, for the parts that bend. */
  bones: THREE.InstancedBufferAttribute[];
  count: number;
}

/**
 * Draws every pedestrian with a handful of instanced meshes (torso, arms, legs, shoes, head, one per hair style,
 * glasses, skirts, jackets), so a whole crowd costs a few dozen draw calls. Close by, people have fingers, laces and
 * eyelids; across the street a simpler shape with the same painted face and clothes does. Torso, arms and legs are smooth shapes that bend
 * at the waist, elbows and knees (see NpcBones). Colors are per instance, so each person has their own skin,
 * clothes and hair; the shader blinks their eyes and moves their mouths. How they move comes from NpcMotion
 * (motion capture, with everybody's own gait); here the hips are set so the feet stand exactly on the ground.
 */
export class NpcRenderer {
  readonly group = new THREE.Group();
  private readonly material = npcMaterial();
  private readonly depthMaterial = withNpcBones(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }));
  private readonly distanceMaterial = withNpcBones(new THREE.MeshDistanceMaterial());
  /** The body near by [1] and far away [0]. */
  private readonly body: Array<Record<'torso' | 'armL' | 'armR' | 'leg' | 'foot' | 'head', Part> & { hair: Part[] }>;
  /** Worn by some: see NpcParts. */
  private readonly worn: Record<'jacket' | 'hoodie' | 'scarf' | 'pack' | 'shirtCollar' | 'beard', Part>;
  private readonly glasses: Part;
  private readonly skirt: Part;
  private readonly robe: Part;
  private readonly collar: Part;
  /** Habits and vestments (see NpcParts). */
  private readonly dress: Record<'hood' | 'scapular' | 'apron' | 'cord' | 'veil' | 'chasuble', Part>;
  private readonly held: Record<'phone' | 'cup', Part>;
  private readonly parts: Part[];
  /** Made when the first umbrella goes up. */
  private umbrellas: Umbrellas | null = null;
  private readonly grip = new THREE.Vector3();
  private readonly top = new THREE.Vector3();
  private count = 0;
  private readonly capacity: number;
  private readonly motion = new NpcMotion();
  private readonly colors = new THREE.Vector4();
  private readonly misc = new THREE.Vector4();
  private readonly style = new THREE.Vector4();
  private readonly root = new THREE.Matrix4();
  private readonly hips = new THREE.Matrix4();
  private readonly chest = new THREE.Matrix4();
  private readonly upper = new THREE.Matrix4();
  private readonly lower = new THREE.Matrix4();
  private readonly a = new THREE.Matrix4();
  private readonly b = new THREE.Matrix4();
  private readonly tmp = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  /** Thigh, shin and shoe matrices of both legs, in the hips' space. */
  private readonly legs = [0, 1].map(() => ({ thigh: new THREE.Matrix4(), shin: new THREE.Matrix4(), foot: new THREE.Matrix4() }));

  /** `robes`: how many people can wear a cassock or habit at once. */
  constructor(capacity: number, robes = 16) {
    void MocapLibrary.load();
    this.capacity = capacity;
    const { near: p, far } = npcParts();
    this.body = [far, p].map((b) => ({
      torso: this.instanced(b.torso, capacity, true),
      armL: this.instanced(b.armL, capacity, true),
      armR: this.instanced(b.armR, capacity, true),
      leg: this.instanced(b.leg, capacity * 2, true),
      foot: this.instanced(b.foot, capacity * 2),
      head: this.instanced(b.head, capacity),
      hair: b.hair.map((g) => this.instanced(g, capacity)),
    }));
    this.worn = {
      jacket: this.instanced(p.jacket, capacity, true), hoodie: this.instanced(p.hoodie, capacity, true), scarf: this.instanced(p.scarf, capacity, true),
      pack: this.instanced(p.pack, capacity, true), shirtCollar: this.instanced(p.shirtCollar, capacity, true), beard: this.instanced(p.beard, capacity),
    };
    this.glasses = this.instanced(p.glasses, capacity);
    this.skirt = this.instanced(p.skirt, capacity, true);
    // (Few people wear a cassock: a small pool is enough.)
    const few = Math.min(capacity, robes);
    this.robe = this.instanced(p.robe, few, true);
    this.collar = this.instanced(p.collar, few);
    this.dress = {
      hood: this.instanced(p.hood, few, true), scapular: this.instanced(p.scapular, few, true), apron: this.instanced(p.apron, few, true),
      cord: this.instanced(p.cord, few, true), veil: this.instanced(p.veil, few), chasuble: this.instanced(p.chasuble, few, true),
    };
    const some = Math.min(capacity, 14);
    this.held = { phone: this.instanced(p.phone, some), cup: this.instanced(p.cup, some) };
    this.parts = [...Object.values(this.held), ...this.body.flatMap(({ hair, ...b }) => [...Object.values(b), ...hair]), ...Object.values(this.worn), this.glasses, this.skirt, this.robe, this.collar, ...Object.values(this.dress)];
    this.group.name = 'Pedestrians';
  }

  private instanced(shape: THREE.BufferGeometry, capacity: number, bends = false): Part {
    const geometry = shape.clone();
    const attribute = (name: string): THREE.InstancedBufferAttribute => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
      geometry.setAttribute(name, a);
      return a;
    };
    const colors = attribute('iColors');
    const misc = attribute('iMisc');
    const style = attribute('iStyle');
    const bones = bends ? ['iBone0', 'iBone1', 'iBone2'].map(attribute) : [];
    const mesh = new THREE.InstancedMesh(geometry, this.material, capacity);
    if (bends) {
      mesh.customDepthMaterial = this.depthMaterial;
      mesh.customDistanceMaterial = this.distanceMaterial;
    }
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.count = 0;
    mesh.onBeforeRender = (_r, _s, camera) => void viewer.setFromMatrixPosition(camera.matrixWorld);
    this.group.add(mesh);
    return { mesh, colors, misc, style, bones, count: 0 };
  }

  begin(): void {
    this.count = 0;
    for (const p of this.parts) p.count = 0;
    this.umbrellas?.begin();
  }

  /** Add one person at feet position `pos`, facing `heading` (0 = +Z). */
  add(pos: THREE.Vector3, heading: number, look: NpcLook, pose: NpcPose): void {
    if (this.count >= this.capacity) return;
    this.count++;
    const { motion, tmp, hips, chest, upper, lower, a, b } = this;
    motion.evaluate(look, pose);
    const s = look.scale;
    const build = look.build ?? 1;
    const depth = 0.94 + 0.06 * build;
    const [style] = personality(look);
    const near = around.copy(pos).applyMatrix4(this.group.matrixWorld).distanceToSquared(viewer) < (NEAR * Math.max(s, 0.8)) ** 2;
    const body = this.body[near ? 1 : 0]!;
    const stride = Math.min(pose.stride, 1.6);
    const run = Math.max(0, stride - 1) / 0.6;
    this.colors.set(pack(look.skin), pack(look.top), pack(look.bottom), pack(look.shoes));
    const long = !!look.jacket || (look.longSleeves ?? (look.robe === true || fract(style * 11.3) > 0.5));
    this.misc.set(pack(look.hair), pose.blink ?? 0, pose.mouth ?? 0, long ? 1 : 0);
    // Whoever has no face of their own gets one from their colours: dark eyes with dark skin and hair, any with fair.
    const fair = look.skin.r + look.skin.g;
    const iris = look.iris ?? (fair < 1.15 ? 0 : Math.floor(fract(style * 29.7) * 5));
    const face = (look.stubble ?? 0) + (look.freckles ? 4 : 0) + 8 * (look.age ?? 0) + (look.lips ? 32 : 0) + 64 * iris;
    const print = look.print ?? 0;
    this.style.set(style, look.robe || look.habit ? 0 : print, face, pack(look.accent ?? (look.hairStyle === 6 ? look.hair : CORD_WHITE)));

    // The legs first, hanging from the hips; then the hips go where the lower shoe just touches the ground.
    hips.makeRotationFromQuaternion(this.joint(J.body));
    let lowest = Infinity;
    for (let side = 0; side < 2; side++) {
      const leg = this.legs[side]!;
      leg.thigh.copy(hips).multiply(tmp.makeTranslation((side ? -1 : 1) * LEG_X * build, 0, 0)).multiply(tmp.makeRotationFromQuaternion(this.joint(J.legL + side * 3)));
      leg.shin.copy(leg.thigh).multiply(tmp.makeTranslation(0, -THIGH, 0)).multiply(tmp.makeRotationFromQuaternion(this.joint(J.kneeL + side * 3)));
      leg.foot.copy(leg.shin).multiply(tmp.makeTranslation(0, -SHIN, 0)).multiply(tmp.makeRotationFromQuaternion(this.joint(J.ankleL + side * 3)));
      const e = leg.foot.elements;
      const sole = e[13]! + e[5]! * SOLE.y;
      lowest = Math.min(lowest, sole + e[9]! * SOLE.heel, sole + e[9]! * SOLE.toe);
    }
    // Joggers leave the ground for a moment in every stride; children bounce a little.
    const push = Math.sin(pose.phase) ** 2;
    const spring = push * (run * 0.05 + (s < 0.8 ? 0.012 * Math.min(1, stride) : 0));
    let hipY = (spring + (pose.hop ?? 0) - lowest) * s;
    hipY += (0.48 - hipY) * pose.sit;
    const kneel = pose.kneel ?? 0;
    hipY += ((THIGH + 0.06) * s + KNEELER - hipY) * kneel;
    hipY += (0.95 - hipY) * pose.ride;
    hipY += (HIP_Y * s + 0.06 - hipY) * pose.fall;

    this.root.makeRotationY(heading).setPosition(pos);
    if (pose.lean) this.root.multiply(tmp.makeRotationZ(pose.lean));
    // Knocked over: tip backwards around the feet until lying on the ground.
    if (pose.fall > 0) this.root.multiply(tmp.makeRotationX(-1.45 * pose.fall));
    this.root.multiply(tmp.makeTranslation(motion.hips[0]! * s, hipY, 0)).multiply(tmp.makeScale(s, s, s));
    hips.premultiply(this.root);

    // Torso: hips and chest, breathing.
    const breathe = Math.sin(pose.time * 2.1 + style * 6) * 0.014 * (1 - Math.min(1, stride) * 0.5);
    chest.copy(hips).multiply(tmp.makeTranslation(0, WAIST_Y, 0)).multiply(tmp.makeRotationFromQuaternion(this.joint(J.torso)));
    a.copy(hips).multiply(tmp.makeScale(build, 1, depth));
    b.copy(chest).multiply(tmp.makeTranslation(0, -WAIST_Y, 0)).multiply(tmp.makeScale(build * (1 + breathe * 0.4), 1, depth * (1 + breathe)));
    this.put(body.torso, a, b);
    if (look.collar) this.put(this.collar, b);
    if (look.hoodie) this.put(this.worn.hoodie, a, b);
    if (near && (print === Print.Check || print === Print.Shirt)) this.put(this.worn.shirtCollar, a, b);
    if (look.scarf) this.put(this.worn.scarf, a, b);
    if (look.pack && pose.sit < 0.5 && pose.fall < 0.1) this.put(this.worn.pack, a, b);
    if (look.jacket) this.dyed(this.worn.jacket, pack(look.jacket), a, b);
    const habit = look.habit ? pack(look.habit) : 0;
    if (look.habit) {
      if (!look.cord) this.dyed(this.dress.scapular, habit, a, b);
      if (!look.veil) this.dyed(this.dress.hood, habit, a, b);
    }
    if (look.chasuble) this.dyed(this.dress.chasuble, pack(look.chasuble), a, b, pack(GOLD));

    // Skirt or cassock: walking, the lower part widens to the front and back just enough for the knees; sitting, it
    // lies over the thighs.
    if (look.robe || look.skirt) {
      const l = this.pitch(J.legL);
      const r = this.pitch(J.legR);
      const stand = 1 - pose.sit;
      const [down, half] = look.robe ? [0.44, 0.19] : [0.36, 0.215];
      // Farthest point of each leg inside the cloth. The hem is an oval, narrower where the legs are, hence the 0.84.
      const flesh = 0.1 * (1 + (build - 1) * 0.7);
      const reach = (lean: number): number => Math.max(half, (Math.sin(lean) * down * stand + flesh) / 0.84);
      const front = reach(-Math.min(l, r));
      // A cassock reaches past the knee, and the shin swings out behind it.
      const shin = (leg: number, knee: number): number => (look.robe ? Math.asin(THREE.MathUtils.clamp(Math.sin(leg) + 0.6 * (Math.sin(leg + this.pitch(knee)) - Math.sin(leg)), -0.95, 0.95)) : leg);
      const back = reach(Math.max(shin(l, J.kneeL), shin(r, J.kneeL + 3)));
      b.copy(hips)
        .multiply(tmp.makeRotationX(((l + r) / 2) * pose.sit))
        .multiply(tmp.makeTranslation(0, 0, (front - back) / 2))
        .multiply(tmp.makeScale(build, look.robe ? 1 - pose.sit * 0.42 - kneel * 0.4 : 1, (depth * ((front + back) / 2) * (1 - pose.sit * 0.45)) / half));
      // (Only a cassock shows its row of buttons.)
      const buttons = this.misc.x;
      if (look.habit || look.chasuble || look.gown) this.misc.x = this.colors.z;
      this.put(look.robe ? this.robe : this.skirt, a, b);
      this.misc.x = buttons;
      if (look.habit) this.dyed(look.cord ? this.dress.cord : this.dress.apron, habit, a, b);
      // Sitting, a robe hangs from the knees down over the shins.
      if (look.robe && pose.sit > 0.35) {
        const [l0, l1] = [this.legs[0]!.shin, this.legs[1]!.shin];
        b.copy(l0);
        for (let i = 12; i < 15; i++) b.elements[i] = (l0.elements[i]! + l1.elements[i]!) / 2;
        b.premultiply(this.root).multiply(tmp.makeTranslation(0, 0.045, 0.005)).multiply(tmp.makeScale(build * 0.86, 1.12 * pose.sit, 0.5));
        this.put(this.skirt, b);
      }
    }

    // Head: a child's is bigger for its body.
    const headSize = s < 0.8 ? 1.2 : 1.07;
    a.copy(chest).multiply(tmp.makeTranslation(0, NECK_Y - WAIST_Y, 0)).multiply(tmp.makeRotationFromQuaternion(this.joint(J.head))).multiply(tmp.makeScale(headSize, headSize, headSize));
    this.put(body.head, a);
    const hair = body.hair[Math.max(0, Math.min(HAIR_STYLES - 1, look.hairStyle ?? 0))];
    if (look.veil) this.dyed(this.dress.veil, habit, a);
    else if (hair) this.put(hair, a);
    if (look.glasses) this.put(this.glasses, a);
    if (look.beard) this.put(this.worn.beard, a);

    // Limbs: sturdier people have thicker arms and legs.
    const thick = 1 + (build - 1) * 0.7;
    // Under a skirt: dark tights. The sleeves of a jacket are the jacket's.
    const { y: top, z: bottom } = this.colors;
    if (look.skirt) this.colors.z = pack(this.tights.copy(look.bottom).multiplyScalar(0.16));
    const shirtPrint = this.style.y;
    for (let side = 0; side < 2; side++) {
      const leg = this.legs[side]!;
      a.copy(this.root).multiply(leg.thigh).multiply(tmp.makeScale(thick, 1, thick));
      b.copy(this.root).multiply(leg.shin).multiply(tmp.makeTranslation(0, THIGH, 0)).multiply(tmp.makeScale(thick, 1, thick));
      // (The legs' second colour is where a skirt covers them.)
      this.colors.y = bottom;
      this.put(body.leg, a, b);
      this.colors.y = top;
      this.put(body.foot, a.copy(this.root).multiply(leg.foot));

      upper.copy(chest).multiply(tmp.makeTranslation((side ? -1 : 1) * SHOULDER_X * build, SHOULDER_Y - HIP_Y - WAIST_Y, 0)).multiply(tmp.makeRotationFromQuaternion(this.joint(J.armL + side * 2)));
      lower.copy(upper).multiply(tmp.makeTranslation(0, -UPPER_ARM, 0)).multiply(tmp.makeRotationFromQuaternion(this.joint(J.elbowL + side * 2)));
      a.copy(upper).multiply(tmp.makeScale(thick, 1, thick));
      b.copy(lower).multiply(tmp.makeTranslation(0, UPPER_ARM, 0)).multiply(tmp.makeScale(thick, 1, thick));
      if (look.jacket) {
        this.colors.y = pack(look.jacket);
        this.style.y = 0;
      }
      this.put(side ? body.armR : body.armL, a, b);
      this.colors.y = top;
      this.style.y = shirtPrint;
      if (side === 1 && (pose.actW ?? 0) > 0.35) {
        if (pose.act === 'phone' || pose.act === 'text') this.dyed(this.held.phone, PHONE, lower);
        else if (pose.act === 'drink') this.dyed(this.held.cup, CUP, lower);
      }
      if (side === 0 && (pose.umbrella ?? 0) > 0.15) {
        if (!this.umbrellas) this.group.add((this.umbrellas = new Umbrellas(this.capacity)).group);
        // The hand holds it; the canopy stays over the head, however the body moves.
        this.grip.set(0, -0.27, 0.02).applyMatrix4(lower);
        this.top.set(pos.x + Math.cos(heading) * 0.09 * s, pos.y + hipY + 1.24 * s, pos.z - Math.sin(heading) * 0.09 * s);
        const open = THREE.MathUtils.smoothstep(pose.umbrella!, 0.35, 1);
        this.umbrellas.add(this.grip, this.top, open, Math.max(s, 0.78), fract(style * 17.7));
      }
    }
    this.colors.z = bottom;
  }

  private readonly tights = new THREE.Color();

  private joint(j: number): THREE.Quaternion {
    return this.q.fromArray(this.motion.rot, j * 4);
  }

  /** How far a thigh points forward (−) or back (+), in radians. */
  private pitch(j: number): number {
    const q = this.joint(j);
    return Math.atan2(2 * (q.w * q.x + q.y * q.z), 1 - 2 * (q.x * q.x + q.z * q.z));
  }

  /** Put a part in a colour of its own (and a second one for its trimmings) instead of the person's clothes. */
  private dyed(part: Part, color: number, m: THREE.Matrix4, second?: THREE.Matrix4, trim?: number): void {
    const { y, z } = this.colors;
    this.colors.y = color;
    if (trim !== undefined) this.colors.z = trim;
    this.put(part, m, second);
    this.colors.y = y;
    this.colors.z = z;
  }

  private put(part: Part, m: THREE.Matrix4, second?: THREE.Matrix4): void {
    const i = part.count;
    if (i >= part.mesh.instanceMatrix.count) return;
    part.count++;
    part.mesh.setMatrixAt(i, m);
    const c = this.colors;
    const f = this.misc;
    part.colors.setXYZW(i, c.x, c.y, c.z, c.w);
    part.misc.setXYZW(i, f.x, f.y, f.z, f.w);
    part.style.setXYZW(i, this.style.x, this.style.y, this.style.z, this.style.w);
    if (second) {
      const e = second.elements;
      for (let r = 0; r < 3; r++) part.bones[r]!.setXYZW(i, e[r]!, e[r + 4]!, e[r + 8]!, e[r + 12]!);
    }
  }

  commit(): void {
    this.umbrellas?.commit();
    for (const p of this.parts) {
      p.mesh.count = p.count;
      p.mesh.visible = p.count > 0;
      if (p.count === 0) continue;
      // Send only the people who are there.
      const send = (a: THREE.InstancedBufferAttribute): void => {
        a.clearUpdateRanges();
        a.addUpdateRange(0, p.count * a.itemSize);
        a.needsUpdate = true;
      };
      send(p.mesh.instanceMatrix);
      send(p.colors);
      send(p.misc);
      send(p.style);
      p.bones.forEach(send);
    }
  }

  /** World position of a person's head top (for speech bubbles). */
  headTop(pos: THREE.Vector3, look: NpcLook, sit: number, out: THREE.Vector3): THREE.Vector3 {
    const hipY = THREE.MathUtils.lerp(HIP_Y * look.scale, 0.48, sit);
    return out.copy(pos).setY(pos.y + hipY + 0.95 * look.scale);
  }

  dispose(): void {
    for (const p of this.parts) {
      p.mesh.geometry.dispose();
      p.mesh.dispose();
    }
    this.umbrellas?.dispose();
    this.material.dispose();
    this.depthMaterial.dispose();
    this.distanceMaterial.dispose();
    this.group.removeFromParent();
  }
}
