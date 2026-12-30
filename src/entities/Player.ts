import type { Collider, KinematicCharacterController, RigidBody } from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { GLIDER, JETPACK, PHYSICS, PLAYER, SLED, SNOW_FEET, WEB } from '../config/gameplay';
import { WORLD } from '../config/world';
import { AssetRegistry } from '../core/AssetRegistry';
import type { CameraTarget, CameraYawSource } from '../core/CameraRig';
import type { Engine, GameSystem } from '../core/Engine';
import { clamp, dampAngle, dampFactor, degToRad, isFiniteNumber, wrapAngle } from '../core/MathUtils';
import type { SaveProvider } from '../core/SaveSystem';
import type { WorldQuery } from '../core/WorldQuery';
import { snowCover } from '../render/SnowCover';
import { communityLevels } from '../systems/CommunityLevels';
import { AvatarAnimator, type AvatarPose } from './AvatarAnimator';
import { AvatarFigures, FIGURES, type FigureId, isFigureId } from './AvatarFigures';
import { type OutfitId, isOutfitId, isWorkOutfit } from './Wardrobe';
import { GliderFlight } from './glider/GliderFlight';
import { GliderRig } from './glider/GliderRig';
import { ThermalField } from './glider/ThermalField';
import { Jetpack } from './Jetpack';
import { probeLedge } from './LedgeProbe';
import { Lightsaber } from './Lightsaber';
import { Locomotion } from './Locomotion';
import { Mantle } from './Mantle';
import { ACTIONS, PlayerActions } from './PlayerActions';
import { handPhone } from '../render/PhoneModel';
import { Sled } from './Sled';
import { moveSafely, type Vehicle } from './vehicles/Vehicle';

type Mode = 'grounded' | 'airborne' | 'climbing' | 'swimming' | 'gliding';

/** Distance from the feet to the capsule center. */
const CENTER_OFFSET = PLAYER.halfHeight + PLAYER.radius;
/** The hips above the feet, standing. */
const HIP_HEIGHT = 0.56;
/** How long each ground lightsaber trick takes (seconds). */
export const SABER_TRICK_TIME = { twirl: 0.8, toss: 1.15, eight: 0.95 } as const;
/** (Reused every frame for lying along a slope on the sled.) */
const TILT = new THREE.Euler(0, 0, 0, 'YXZ');
/** The glider only opens with this much air below the feet. */
const GLIDE_CLEARANCE = 1.6;

/**
 * The explorer: a kinematic Rapier capsule driven by a character controller.
 * Physics runs in fixedUpdate at 60 Hz; the mesh is interpolated in update().
 * Movement is camera-relative, with coyote time and jump buffering so the
 * controls forgive a child's timing. Jumps can be short or full, a second
 * press in the air does a flip, a third opens the paraglider. Big drops end
 * in a roll, never in harm. Deep water switches to gentle swimming.
 */
export class Player implements GameSystem, CameraTarget {
  readonly mesh: THREE.Object3D;
  readonly collider: Collider;
  readonly velocity = new THREE.Vector3();
  /** Interpolated capsule center, used by camera and rendering. */
  readonly renderPosition = new THREE.Vector3();
  /** Rising air for the glider (its activity is set by the thermal visuals from the weather). */
  readonly thermals = new ThermalField();
  /** Yaw of the explorer's body; 0 faces +Z. */
  facing = Math.PI;
  /** Inside a building: no glider (the ceiling is low!). */
  indoors = false;
  /** In a church: only a slow walk, and the lightsaber, jetpack and whatever you held stay away until you leave. */
  private hushed: { saber: boolean; jetpack: boolean } | null = null;
  private hushTold = 0;
  /** While indoors, saves record this outdoor spot instead (interiors aren't saved). */
  saveOverride: { x: number; y: number; z: number; facing: number } | null = null;
  /** Stamina, roll, wave, sitting, riding, tumbling. */
  readonly actions = new PlayerActions();
  /** Something from the backpack is in the explorer's hand (shown by the backpack system). */
  readonly hand = new THREE.Group();
  /** J puts it on; hold jump in the air to fly. */
  readonly jetpack: Jetpack;
  /** The secret lightsaber (switched on by the park easter egg). */
  readonly saber: Lightsaber;
  /** Type "slee" on snow to get on. */
  readonly sled: Sled;
  /** The glider stays in the backpack (during a small game). */
  packedAway = false;
  private sledTurn = 0;
  /** Seconds left of a slip on the snow, whether it ends in a fall, and a while without another. */
  private slipFor = 0;
  private slipFalls = false;
  private slipPause: number = SNOW_FEET.pause;
  /** Someone nearby to look at (head and eyes follow); set by the crowd. */
  readonly lookTarget = new THREE.Vector3();
  hasLookTarget = false;
  private bumpCooldown = 0;
  private jetFlying = false;
  private headHidden = false;
  private headProxy: THREE.Mesh | null = null;
  /** Web swinging: where the line is fastened and how long it is. */
  private swing: { anchor: THREE.Vector3; length: number } | null = null;
  /** A short scripted walk (stepping out of a taxi): feet target and seconds left. Input is ignored meanwhile. */
  private autoWalk: { x: number; z: number; time: number } | null = null;
  /** Smoothed vertical speed of the ground under us while walking (stairs up/down), and seconds spent falling. */
  private climbRate = 0;
  private lastRenderY = 0;
  private fallTime = 0;
  /** A short scripted move (climbing into or out of a vehicle), centers `from` → `to` with a hop. */
  private board: { t: number; dur: number; from: THREE.Vector3; to: THREE.Vector3; f0: number; f1: number; pose: AvatarPose; done: () => void; hop: number; poseAt: number } | null = null;

  private mode: Mode = 'airborne';
  private coyote = 0;
  private jumpBuffer = 0;
  private jumpHeld = false;
  private airJumps = 1;
  /** The current rise came from a ground jump and may still be cut short. */
  private cuttable = false;
  private swimCooldown = 0;
  private runHeld = false;
  private sprinting = false;
  private skidding = false;
  private turnRate = 0;
  /** Where the body faced one fixed step ago (drawn in between, like the position). */
  private prevFacing = Math.PI;
  private stepTimer = 0;
  private gliderTipShown = false;
  private readonly mantle = new Mantle();
  private readonly locomotion = new Locomotion();
  private readonly flight = new GliderFlight();
  private readonly gliderRig: GliderRig;
  private vehicle: Vehicle | null = null;
  private readonly wish = new THREE.Vector3();
  private readonly prev = new THREE.Vector3();
  private readonly curr = new THREE.Vector3();
  private readonly spawnCenter = new THREE.Vector3();
  private readonly desired = new THREE.Vector3();
  private readonly feet = new THREE.Vector3();
  private readonly probeDir = new THREE.Vector3();

  private readonly engine: Engine;
  private readonly cameraYaw: CameraYawSource;
  private readonly world: WorldQuery;
  private readonly body: RigidBody;
  private readonly controller: KinematicCharacterController;
  private readonly animator: AvatarAnimator;
  private readonly figures: AvatarFigures;

  constructor(engine: Engine, cameraYaw: CameraYawSource, world: WorldQuery, spawnFeet: THREE.Vector3) {
    this.engine = engine;
    this.cameraYaw = cameraYaw;
    this.world = world;
    const { R, world: physicsWorld } = engine.physics;

    this.spawnCenter.copy(spawnFeet).setY(spawnFeet.y + CENTER_OFFSET);
    const c = this.spawnCenter;
    this.body = physicsWorld.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(c.x, c.y, c.z));
    this.collider = physicsWorld.createCollider(R.ColliderDesc.capsule(PLAYER.halfHeight, PLAYER.radius), this.body);

    this.controller = physicsWorld.createCharacterController(0.02);
    this.controller.enableAutostep(PLAYER.autoStepHeight, 0.2, false);
    this.controller.enableSnapToGround(0.3);
    this.controller.setMaxSlopeClimbAngle(degToRad(PLAYER.maxSlopeClimbDeg));
    this.controller.setMinSlopeSlideAngle(degToRad(PLAYER.minSlopeSlideDeg));
    this.controller.setSlideEnabled(true);
    this.controller.setApplyImpulsesToDynamicBodies(true);

    this.figures = new AvatarFigures(engine.assets);
    this.mesh = this.figures.root;
    engine.scene.add(this.mesh);
    this.animator = new AvatarAnimator(this.mesh);
    this.gliderRig = new GliderRig(engine.assets, this.mesh);
    // Held items hang off the right hand (the forearm's end).
    const elbowR = this.mesh.getObjectByName('elbowR');
    this.hand.position.set(0, -0.3, 0.05);
    (elbowR ?? this.mesh).add(this.hand);
    this.saber = new Lightsaber(elbowR ?? this.mesh);
    this.jetpack = new Jetpack(engine.assets, this.mesh.getObjectByName('torso') ?? this.mesh);
    this.sled = new Sled(this.mesh);
    this.teleport(this.spawnCenter, this.facing);
    // A quest done: arms up, cheering.
    this.offQuestDone = engine.events.on('quest:done', () => this.animator.cheer());
  }

  private readonly offQuestDone: () => void;

  /** Who you play as. */
  get figure(): FigureId {
    return this.figures.current;
  }

  /** What each figure put on last (their own choice; work clothes on top of it while there's a job going). */
  private readonly closet: Record<FigureId, OutfitId> = { explorer: 'own', joy: 'own' };
  private workwear: OutfitId | null = null;
  /** Work clothes you may keep: earned with a first finished shift. */
  private readonly earned = new Set<OutfitId>();

  /** What you have on. */
  get outfit(): OutfitId {
    return this.figures.outfit;
  }

  /** What a figure wears (when not at work). */
  outfitOf(id: FigureId): OutfitId {
    return this.closet[id];
  }

  /** Change into the other figure, whatever the player is doing at the moment. */
  setFigure(id: FigureId): void {
    this.dress(id, this.workwear ?? this.closet[id]);
  }

  /** May you put this on yourself? */
  owns(outfit: OutfitId): boolean {
    return !isWorkOutfit(outfit) || this.earned.has(outfit);
  }

  /** Keep these work clothes. Returns false if they were yours already. */
  earn(outfit: OutfitId): boolean {
    if (this.owns(outfit)) return false;
    this.earned.add(outfit);
    return true;
  }

  /** Put something else on. */
  setOutfit(outfit: OutfitId): void {
    this.closet[this.figure] = outfit;
    this.workwear = null;
    this.dress(this.figure, outfit);
  }

  /** Work clothes for as long as the job lasts (null: back into your own). */
  setWorkwear(outfit: OutfitId | null): void {
    this.workwear = outfit;
    this.dress(this.figure, outfit ?? this.closet[this.figure]);
  }

  private dress(id: FigureId, outfit: OutfitId): void {
    if (id === this.figures.current && outfit === this.figures.outfit) return;
    const hidden = this.headHidden;
    this.setHeadHidden(false);
    this.figures.wear(id, outfit);
    this.animator.attach(this.mesh);
    this.setHeadHidden(hidden);
    this.engine.events.emit('player:figure', { figure: id });
  }

  figureSaveProvider(): SaveProvider {
    return {
      collect: () => ({ figure: this.figure, outfits: { ...this.closet }, earned: [...this.earned] }),
      apply: (data) => {
        const d = data as { figure?: unknown; outfits?: Partial<Record<FigureId, unknown>>; earned?: unknown } | null;
        if (Array.isArray(d?.earned)) for (const o of d.earned) if (isOutfitId(o)) this.earned.add(o);
        for (const id of FIGURES) {
          const o = d?.outfits?.[id];
          if (isOutfitId(o) && this.owns(o)) this.closet[id] = o;
        }
        this.setFigure(isFigureId(d?.figure) ? d.figure : this.figure);
      },
    };
  }

  /** Sitting, riding as a passenger, picking yourself up after a tumble, or climbing in/out. */
  get busy(): boolean {
    return this.actions.locked || this.board !== null || this.autoWalk !== null;
  }

  /** Standing (or walking) on your own two feet, doing nothing special: the menu can show you from the front. */
  get standing(): boolean {
    return this.mode === 'grounded' && this.mesh.visible && !this.busy && !this.vehicle && !this.swing && !this.mantle.active && !this.sled.on;
  }

  /** What the avatar is doing (for friends you play with). */
  get showing(): Readonly<AvatarAnimator['shown']> & { dancing: boolean } {
    return { ...this.animator.shown, dancing: this.animator.dancing };
  }

  /** Hear about every one-off move: a jump, a wave, a trick. */
  set onMove(tell: AvatarAnimator['onMove']) {
    this.animator.onMove = tell;
  }

  private phone: { figure: FigureId; model: THREE.Group } | null = null;

  /** Your phone is in your hand (whatever else you held stays out of sight meanwhile). */
  get phoneOut(): boolean {
    return this.animator.phoning;
  }

  set phoneOut(out: boolean) {
    this.animator.phoning = out;
    if (out && this.phone?.figure !== this.figure) {
      this.phone?.model.removeFromParent();
      const model = handPhone(this.figure);
      (this.mesh.getObjectByName('elbowR') ?? this.mesh).add(model);
      this.phone = { figure: this.figure, model };
    }
    if (this.phone) this.phone.model.visible = out && !this.saber.group.visible;
    if (out) this.hand.visible = false;
  }

  /** Breathe and look about while the rest of the game stands still (behind the menu). */
  pose(dt: number): void {
    this.animator.update(dt, 'idle', 0, 0);
  }

  /** "Hi, it's me!" (chosen in the menu). */
  greet(): void {
    this.animator.wave(1.5);
  }

  /** Arms up! */
  cheer(): void {
    this.animator.cheer();
  }

  /** Throw something (a newspaper) with a swing of the arm. */
  toss(): void {
    this.animator.swing();
  }

  /** Sit down on a bench seat (feet position of the seat front, facing out). */
  sit(seat: { x: number; y: number; z: number; facing: number }): void {
    this.stopGliding();
    this.actions.seat = seat;
    this.velocity.set(0, 0, 0);
    this.facing = seat.facing;
    this.prevFacing = seat.facing;
    this.curr.set(seat.x, seat.y + CENTER_OFFSET + 0.02, seat.z);
    this.body.setNextKinematicTranslation(this.curr);
  }

  standUp(): void {
    const seat = this.actions.seat;
    if (!seat) return;
    this.actions.seat = null;
    // Step forward off the bench.
    this.curr.x += Math.sin(seat.facing) * 0.55;
    this.curr.z += Math.cos(seat.facing) * 0.55;
    this.mode = 'airborne';
  }

  /**
   * First person: hide the head from the camera (you look out from inside
   * it). An invisible ball round the head keeps casting the head's shadow;
   * the camera is inside it, so it never shows (not even in the AO pass).
   */
  get isHeadHidden(): boolean {
    return this.headHidden;
  }

  setHeadHidden(hidden: boolean): void {
    if (hidden === this.headHidden) return;
    this.headHidden = hidden;
    const head = this.mesh.getObjectByName('head');
    if (!head) return;
    if (!this.headProxy) {
      const proxy = new THREE.Mesh(new THREE.SphereGeometry(0.25, 12, 8), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
      proxy.name = 'headShadow';
      proxy.castShadow = true;
      proxy.position.y = 0.02;
      head.add(proxy);
      this.headProxy = proxy;
    }
    for (const c of head.children) if (c !== this.headProxy) c.visible = !hidden;
    this.headProxy.visible = hidden;
  }

  /** Where the explorer's eyes are (world), for first person; false while the explorer isn't shown. */
  eyePosition(out: THREE.Vector3): boolean {
    if (!this.mesh.visible) return false;
    const head = this.mesh.getObjectByName('head');
    if (!head) return false;
    this.mesh.updateMatrixWorld(true);
    head.localToWorld(out.set(0, 0.03, 0.15));
    return true;
  }

  /** Hanging from a web line: the anchor point and the line's length. */
  get swinging(): boolean {
    return this.swing !== null;
  }

  /** The current web anchor (null when not swinging). */
  get swingAnchor(): THREE.Vector3 | null {
    return this.swing?.anchor ?? null;
  }

  /**
   * Hang from a web line fastened at `anchor` (world). Standing on the
   * ground, you're pulled up into the air first.
   */
  startSwing(anchor: THREE.Vector3, length: number): void {
    this.stopGliding();
    this.mantle.cancel();
    this.actions.seat = null;
    if (this.mode === 'grounded') {
      // A springy launch up toward the line.
      const dx = anchor.x - this.curr.x;
      const dz = anchor.z - this.curr.z;
      const d = Math.hypot(dx, dz) || 1;
      this.velocity.set((dx / d) * 5, WEB.launch, (dz / d) * 5);
      this.animator.jump();
    }
    this.mode = 'airborne';
    this.swing = { anchor: anchor.clone(), length: Math.max(WEB.minLength, length) };
  }

  /** Let go of the line: fly on with a little hop (and a double jump ready again). */
  endSwing(): void {
    if (!this.swing) return;
    this.swing = null;
    if (this.mode === 'airborne') {
      this.velocity.y = Math.max(this.velocity.y, 0) + WEB.releaseHop;
      this.airJumps = 1;
    }
  }

  /** Shorten the line (climb up it). */
  reelIn(dt: number): void {
    if (this.swing) this.swing.length = Math.max(WEB.minLength, this.swing.length - WEB.reelSpeed * dt);
  }

  /** A trick in the air (flip, backflip, spin, superhero dive). False on the ground. */
  trick(kind: 'flip' | 'backflip' | 'spin' | 'superman'): boolean {
    if (this.mode !== 'airborne' && this.mode !== 'gliding') return false;
    this.animator.trick(kind);
    return true;
  }

  /**
   * A lightsaber trick (the saber must be on). On the ground: twirl it in the fist, a pirouette with the blade
   * out, toss it up spinning and catch it, or swoosh a figure of eight; in the air: a somersault. False when the
   * trick can't be done right now.
   */
  saberTrick(kind: 'twirl' | 'spin' | 'toss' | 'eight' | 'flip'): boolean {
    if (!this.saber.on || this.saber.busy || this.actions.riding || this.actions.seat || this.actions.tumble > 0 || this.vehicle) return false;
    if (kind === 'flip') {
      if (this.mode !== 'airborne') return false;
      this.animator.trick('flip');
      return true;
    }
    if (this.mode !== 'grounded') return false;
    if (kind === 'spin') this.animator.trick('spin');
    else this.animator.saberTrick(kind, SABER_TRICK_TIME[kind]);
    if (kind === 'twirl') this.saber.twirl(SABER_TRICK_TIME.twirl);
    if (kind === 'toss') this.saber.toss(SABER_TRICK_TIME.toss);
    return true;
  }

  /** Feet on the ground (or swimming): tricks are over. */
  get landed(): boolean {
    return this.mode === 'grounded' || this.mode === 'swimming';
  }

  /** Become a passenger (bus/taxi): hidden, no collider; the ride system moves us each frame. */
  beginRide(): void {
    this.stopGliding();
    this.actions.seat = null;
    this.actions.riding = true;
    this.collider.setEnabled(false);
    this.mesh.visible = false;
    this.velocity.set(0, 0, 0);
  }

  /** Follow the vehicle we ride in (capsule center). */
  rideAt(center: THREE.Vector3, facing: number): void {
    this.curr.copy(center);
    this.facing = facing;
  }

  /**
   * On a fairground ride (after beginRide): the ride puts the explorer's
   * mesh in the seat each frame; this keeps them sitting (arms up when `cheer`).
   */
  poseRide(dt: number, at: THREE.Vector3, rotation: THREE.Euler, cheer: boolean): void {
    this.mesh.visible = true;
    this.mesh.position.copy(at);
    this.mesh.rotation.copy(rotation);
    if (cheer) this.animator.wave(0.3);
    this.animator.update(dt, 'sit', 0, 0);
    this.curr.set(at.x, at.y + CENTER_OFFSET, at.z);
    this.prev.copy(this.curr);
    this.renderPosition.copy(this.curr);
  }

  endRide(feet: THREE.Vector3, facing: number): void {
    this.actions.riding = false;
    this.collider.setEnabled(true);
    this.mesh.visible = true;
    this.teleport(new THREE.Vector3(feet.x, feet.y + CENTER_OFFSET + 0.05, feet.z), facing);
  }

  get isSwimming(): boolean {
    return this.mode === 'swimming';
  }

  get isGliding(): boolean {
    return this.mode === 'gliding';
  }

  /** Standing or walking on solid ground (for footsteps). */
  get onGround(): boolean {
    return this.mode === 'grounded' && !this.mantle.active;
  }

  /** Flying with the jetpack right now (in the air with it on). */
  get isJetFlying(): boolean {
    return this.jetFlying;
  }

  /** 0..1: how much the camera should widen and pull back for speed (sprinting, gliding, jetpack). */
  get cameraBoost(): number {
    if (this.sled.on) return clamp(Math.hypot(this.velocity.x, this.velocity.z) / 14, 0, 0.9);
    return this.mode === 'gliding' || this.swing ? 1 : this.jetFlying ? 0.7 : this.sprinting ? 0.3 : 0;
  }

  get cameraClearance(): number {
    return this.sled.on ? 2.4 : 0.4;
  }

  /** While gliding, swinging or jetting the camera swings in behind quickly so the view ahead stays clear. */
  get cameraFollowFast(): boolean {
    return this.mode === 'gliding' || this.jetFlying || this.sled.on || this.swing !== null;
  }

  /** The vehicle the explorer is in, if any. */
  get driving(): Vehicle | null {
    return this.vehicle;
  }

  /** Climb into a vehicle: the explorer's own collider switches off; a visible rider sits on the seat. */
  enterVehicle(vehicle: Vehicle): void {
    this.stopGliding();
    this.vehicle = vehicle;
    this.collider.setEnabled(false);
    this.velocity.set(0, 0, 0);
    this.mantle.cancel();
    this.mesh.visible = vehicle.spec.seat !== null || vehicle.model.driver !== undefined;
  }

  /** Step out next to the vehicle (feet position given). */
  exitVehicle(feet: THREE.Vector3, facing: number): void {
    this.vehicle = null;
    this.collider.setEnabled(true);
    this.mesh.visible = true;
    this.teleport(new THREE.Vector3(feet.x, feet.y + CENTER_OFFSET + 0.05, feet.z), facing);
  }

  /** Walk to (x, z) on your own for up to `seconds` (cutscenes like stepping out of a taxi). */
  walkTo(x: number, z: number, seconds: number): void {
    this.autoWalk = { x, z, time: seconds };
  }

  /** Still walking on your own (walkTo)? */
  get autoWalking(): boolean {
    return this.autoWalk !== null;
  }

  /** In a scripted climb (into or out of a vehicle). */
  get boarding(): boolean {
    return this.board !== null;
  }

  /**
   * Climb from the current spot to `toCenter` (capsule center) over `seconds`,
   * turning to `facing`, with a little hop; the collider is off meanwhile.
   * `done` runs at the end (enter the vehicle, or land on your feet).
   */
  /**
   * `hop` is the arc height (negative = duck, as when slipping into a car seat); `poseAt` is when (0–1) the
   * body takes the end pose instead of the in-the-air one.
   */
  climb(toCenter: THREE.Vector3, facing: number, seconds: number, pose: AvatarPose, done: () => void, hop = 0.35, poseAt = 0.75): void {
    this.stopGliding();
    this.autoWalk = null;
    this.actions.seat = null;
    this.collider.setEnabled(false);
    this.velocity.set(0, 0, 0);
    this.mesh.visible = true;
    this.board = { t: 0, dur: seconds, from: this.renderPosition.clone(), to: toCenter.clone(), f0: this.facing, f1: facing, pose, done, hop, poseAt };
  }

  /** Climb out of the vehicle: start in the seat (`fromCenter`) and step down to `feet`. */
  climbOut(fromCenter: THREE.Vector3, feet: THREE.Vector3, facing: number, seconds: number, hop = 0.35): void {
    this.vehicle = null;
    this.curr.copy(fromCenter);
    this.prev.copy(fromCenter);
    this.renderPosition.copy(fromCenter);
    this.climb(new THREE.Vector3(feet.x, feet.y + CENTER_OFFSET + 0.05, feet.z), facing, seconds, hop < 0 ? 'idle' : 'air', () => {
      this.collider.setEnabled(true);
      this.teleport(new THREE.Vector3(feet.x, feet.y + CENTER_OFFSET + 0.05, feet.z), facing);
    }, hop, 0.85);
  }

  private stepBoard(dt: number): void {
    const b = this.board;
    if (!b) return;
    b.t += dt;
    const u = Math.min(1, b.t / b.dur);
    const k = u * u * (3 - 2 * u);
    this.renderPosition.lerpVectors(b.from, b.to, k);
    this.renderPosition.y += Math.sin(u * Math.PI) * b.hop;
    this.curr.copy(this.renderPosition);
    this.prev.copy(this.renderPosition);
    this.facing = b.f0 + wrapAngle(b.f1 - b.f0) * Math.min(1, k * 1.6);
    this.mesh.position.set(this.renderPosition.x, this.renderPosition.y - CENTER_OFFSET, this.renderPosition.z);
    this.mesh.rotation.set(0, this.facing, 0);
    // A duck (into or out of a car) is stepped, not jumped: small steps, then the end pose.
    const ducking = b.hop < 0;
    this.animator.update(dt, u < b.poseAt ? (ducking ? 'move' : 'air') : b.pose, ducking && u < b.poseAt ? 1.3 : 0, u < 0.5 ? 1 : -1, 0);
    if (u >= 1) {
      this.board = null;
      b.done();
    }
  }

  get quiet(): boolean {
    return this.hushed !== null;
  }

  /** The lightsaber is on, or was when we walked into church (that's what gets saved). */
  get saberOut(): boolean {
    return this.saber.on || this.hushed?.saber === true;
  }

  /** Into a church (put everything away) or out again (take it back out). */
  setQuiet(on: boolean): void {
    if (on === this.quiet) return;
    if (on) {
      this.hushed = { saber: this.saber.on, jetpack: this.jetpack.equipped };
      this.saber.set(false);
      if (this.jetpack.equipped) this.jetpack.toggle();
      this.stopGliding();
      this.animator.dance(0);
    } else {
      const had = this.hushed;
      this.hushed = null;
      if (had?.saber) this.saber.set(true);
      if (had?.jetpack && !this.jetpack.equipped) this.jetpack.toggle();
    }
  }

  /** "Not in church": a friendly reminder, now and then. */
  remindQuiet(): void {
    if (performance.now() < this.hushTold) return;
    this.hushTold = performance.now() + 7000;
    this.engine.events.emit('ui:toast', { icon: 'hand', text: 'churchQuiet' });
  }

  /** Read this frame's input once, before the fixed steps. */
  frameStart(dt = 0): void {
    if (this.board) {
      this.wish.set(0, 0, 0);
      this.jumpBuffer = 0;
      return;
    }
    if (this.vehicle) return;
    const walk = this.autoWalk;
    if (walk) {
      walk.time -= dt;
      const dx = walk.x - this.curr.x;
      const dz = walk.z - this.curr.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.25 || walk.time <= 0 || this.actions.riding) {
        this.autoWalk = null;
        this.wish.set(0, 0, 0);
      } else {
        this.wish.set((dx / d) * 0.55, 0, (dz / d) * 0.55);
      }
      this.jumpBuffer = 0;
      this.runHeld = false;
      return;
    }
    const input = this.engine.input.snapshot;
    const a = this.actions;
    if (input.sledPressed) this.toggleSled();
    else if (this.sled.on && input.interactPressed && this.engine.prompts.isTop('sled')) {
      // (This press is used up: it mustn't open the car you happened to stop beside.)
      input.interactPressed = false;
      this.setSled(false);
    }
    if (input.wavePressed && !a.riding && a.tumble <= 0) {
      if (this.saber.on) {
        // With the lightsaber out, "wave" becomes a big swoosh.
        this.animator.swing();
        this.engine.events.emit('player:swing', { position: this.feetPosition(), color: this.saber.color });
      } else {
        a.wave = ACTIONS.waveTime;
        this.animator.wave(ACTIONS.waveTime);
        this.engine.events.emit('player:wave', { position: this.feetPosition() });
      }
    }
    // B: dance (again to stop; walking off stops it too).
    if (input.dancePressed && !this.quiet && !a.riding && a.tumble <= 0 && this.mode === 'grounded' && !a.seat && !this.sled.on) {
      if (this.animator.dancing) this.animator.dance(0);
      else {
        this.animator.dance(10);
        this.engine.events.emit('player:dance', { position: this.feetPosition() });
      }
    }
    if (this.quiet) {
      const moving = Math.hypot(input.moveX, input.moveY) > 0.3;
      if (input.jetpackPressed || input.rollPressed || input.dancePressed || (input.jumpPressed && !a.seat) || (input.run && moving)) this.remindQuiet();
    } else {
      if (input.jetpackPressed && !a.riding) this.toggleJetpack();
      if (input.rollPressed) a.requestRoll();
    }
    // Sitting: any push on the stick (or jump) stands you up.
    if (a.seat && (Math.hypot(input.moveX, input.moveY) > 0.5 || input.jumpPressed)) this.standUp();
    if (a.locked) {
      this.wish.set(0, 0, 0);
      this.jumpBuffer = 0;
      return;
    }
    if (input.jumpPressed && !this.quiet) this.jumpBuffer = PLAYER.jumpBuffer;
    this.jumpHeld = input.jumpHeld && !this.quiet;
    // Out of breath: no running until you've rested a bit.
    this.runHeld = input.run && !a.tired && !this.quiet;
    // Camera-relative: "forward" is always away from the camera.
    const yaw = this.cameraYaw.yaw;
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    this.wish.set(-sin * input.moveY + cos * input.moveX, 0, -cos * input.moveY - sin * input.moveX);
    if (this.quiet) this.wish.multiplyScalar(PLAYER.churchPace);
  }

  fixedUpdate(dt: number): void {
    this.prev.copy(this.curr);
    this.prevFacing = this.facing;
    if (this.board) return;
    // While driving, ride along (keeps saves and streaming focused on the vehicle).
    if (this.vehicle) {
      this.curr.copy(this.vehicle.renderPosition);
      return;
    }
    const a = this.actions;
    if (a.riding) return;
    if (a.seat) {
      this.velocity.set(0, 0, 0);
      this.stamina(dt, 0);
      return;
    }
    this.bumpCooldown = Math.max(0, this.bumpCooldown - dt);
    // Hold still until the ground under us has streamed in (indoors the room is our ground, whatever streams outside).
    if (!this.indoors && !this.world.isPhysicsReady(this.curr.x, this.curr.z)) return;
    if (this.mantle.active) {
      if (this.mantle.step(dt, this.curr)) this.mode = 'grounded';
      this.body.setNextKinematicTranslation(this.curr);
      return;
    }
    const facingBefore = this.facing;

    this.swimCooldown = Math.max(0, this.swimCooldown - dt);
    this.updateWaterState();
    const grounded = this.mode === 'grounded';
    const swimming = this.mode === 'swimming';
    if (this.sled.on && (swimming || this.indoors || a.tumble > 0 || this.snowHere() < SLED.leaveSnow)) this.setSled(false);
    const sledding = this.sled.on;
    this.coyote = grounded ? PLAYER.coyoteTime : Math.max(0, this.coyote - dt);
    this.jumpBuffer = Math.max(0, this.jumpBuffer - dt);
    if (grounded || swimming) this.airJumps = 1;

    // Climb attempts: jump at a ledge while standing, or push into one while airborne, swimming or gliding.
    if (this.jumpBuffer > 0 && grounded && !sledding && this.tryClimb(PLAYER.climbMinHeight, PLAYER.climbMaxHeight)) return;
    const pushing = this.wish.lengthSq() > 0.25;
    if (!grounded && pushing && !sledding && this.velocity.y < 4 && this.tryClimb(0.15, swimming ? 1.5 : 0.9)) return;

    if (a.takeRoll(grounded && !sledding)) {
      // Dodge roll: a burst forward (or where the stick points).
      const dir = this.wish.lengthSq() > 0.04 ? Math.atan2(this.wish.x, this.wish.z) : this.facing;
      const speed = Math.max(Math.hypot(this.velocity.x, this.velocity.z) + 1.5, ACTIONS.rollSpeed);
      this.facing = dir;
      this.velocity.x = Math.sin(dir) * speed;
      this.velocity.z = Math.cos(dir) * speed;
      this.animator.roll();
    }
    const firingBefore = this.jetpack.firing;
    this.jetpack.firing = false;
    if (this.swing && (swimming || this.indoors)) this.swing = null;
    if (this.swing) {
      this.swingStep(dt);
    } else if (this.mode === 'gliding') {
      this.glide(dt);
    } else if (sledding) {
      this.slide(dt, grounded);
    } else if (a.roll > 0 || a.tumble > 0) {
      // Rolling (or lying after a bonk): no steering, the burst slowly fades.
      const drag = Math.exp(-(a.tumble > 0 ? 4 : 1.2) * dt);
      this.velocity.x *= drag;
      this.velocity.z *= drag;
      const jumped = this.vertical(dt, grounded, swimming);
      this.move(dt, jumped);
    } else if (this.jetpack.equipped && !grounded && !swimming) {
      this.sprinting = false;
      this.skidding = false;
      this.jetStep(dt);
    } else {
      const step = this.locomotion.step(dt, this.velocity, this.wish, grounded, swimming, this.runHeld, a.tired, grounded ? this.footing(dt) : 1);
      this.sprinting = step.sprinting;
      this.skidding = step.skidding;
      const jumped = this.vertical(dt, grounded, swimming);
      this.move(dt, jumped);
    }
    const hSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    const effort = !grounded || sledding || hSpeed < 0.3 ? 0 : this.sprinting ? 3 : this.runHeld && hSpeed > PLAYER.walkSpeed + 0.5 ? 2 : 1;
    this.stamina(dt, swimming && hSpeed > 0.3 ? 1 : effort);

    // Turn smoothly toward the direction of travel (the glider steers itself).
    if (this.swing && hSpeed > 1 && !this.cameraYaw.firstPerson) {
      // Swinging: face the way you're flying.
      this.facing = dampAngle(this.facing, Math.atan2(this.velocity.x, this.velocity.z), 6, dt);
    } else if (!this.cameraYaw.firstPerson && this.mode !== 'gliding' && !sledding && this.slipFor <= 0 && a.roll <= 0 && a.tumble <= 0 && hSpeed > 0.3 && this.wish.lengthSq() > 0.01 && !this.skidding) {
      this.facing = dampAngle(this.facing, Math.atan2(this.velocity.x, this.velocity.z), PLAYER.turnSharpness, dt);
    }
    // First person: the body turns with the view (so A/D step sideways and you never look out of the back of your head).
    if (this.cameraYaw.firstPerson && this.mode !== 'gliding' && !sledding && a.roll <= 0 && a.tumble <= 0) {
      this.facing = dampAngle(this.facing, this.cameraYaw.yaw + Math.PI, 16, dt);
    }
    const rate = wrapAngle(this.facing - facingBefore) / dt;
    this.turnRate += (rate - this.turnRate) * dampFactor(10, dt);
    this.jetpack.step(dt, this.mode === 'grounded');
    this.jetFlying = this.jetpack.equipped && this.mode === 'airborne';
    if (this.jetpack.firing !== firingBefore) this.engine.events.emit('player:thrust', { on: this.jetpack.firing });
    this.dust(dt);
    this.safetyNet();
  }

  update(dt: number, alpha: number): void {
    const fit = this.vehicle?.model.driverScale ?? 1;
    this.mesh.scale.setScalar(this.mesh.scale.x + (fit - this.mesh.scale.x) * Math.min(1, dt * 12));
    if (this.board) {
      this.stepBoard(dt);
      this.gliderRig.update(dt, 0);
      this.jetpack.update(dt);
      this.saber.update(dt);
      this.sled.update(dt);
      return;
    }
    // (In a vehicle: rideAlong, once the vehicle itself has moved.)
    if (this.vehicle) return;
    const a = this.actions;
    if (a.riding) {
      this.gliderRig.update(dt, 0);
      this.renderPosition.copy(this.curr);
      this.prev.copy(this.curr);
      return;
    }
    this.renderPosition.lerpVectors(this.prev, this.curr, alpha);
    this.mesh.position.set(this.renderPosition.x, this.renderPosition.y - CENTER_OFFSET, this.renderPosition.z);
    this.mesh.rotation.set(0, this.prevFacing + wrapAngle(this.facing - this.prevFacing) * alpha, 0);
    this.sled.update(dt);
    if (Math.abs(this.sled.pitch) > 0.002) this.mesh.quaternion.setFromEuler(TILT.set(this.sled.pitch, this.mesh.rotation.y, 0));
    this.animator.pedals = null;

    const hSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    const poses: Record<Mode, AvatarPose> = { climbing: 'climb', swimming: 'swim', airborne: 'air', grounded: 'idle', gliding: 'glide' };
    let pose = this.mantle.active ? 'climb' : poses[this.mode];
    if (pose === 'air' && this.jetpack.equipped) pose = 'jet';
    // How fast the ground under us rises or drops while walking (stairs), and how long we've been falling.
    if (dt > 0) {
      const rate = (this.renderPosition.y - this.lastRenderY) / dt;
      this.climbRate += ((this.mode === 'grounded' ? clamp(rate, -6, 6) : 0) - this.climbRate) * dampFactor(10, dt);
      this.fallTime = this.mode === 'airborne' && this.velocity.y < -6 && !this.jetpack.equipped ? this.fallTime + dt : 0;
    }
    this.lastRenderY = this.renderPosition.y;
    if (a.seat) pose = 'sit';
    else if (this.sled.on) pose = 'sled';
    else if (this.swing) pose = 'swing';
    else if (a.tumble > 0) pose = 'tumble';
    else if (pose === 'idle' && this.slipFor > 0) pose = 'slip';
    else if (pose === 'idle' && this.skidding) pose = 'skid';
    else if (pose === 'idle' && hSpeed > 0.2) pose = this.climbRate > 0.5 ? 'stairsUp' : this.climbRate < -0.5 ? 'stairsDown' : 'move';
    else if (pose === 'air' && this.fallTime > 0.45) pose = 'fall';
    // Panting while out of breath, and a little after.
    const tiredTarget = a.tired ? 1 : a.stamina < 0.25 ? (0.25 - a.stamina) * 2 : 0;
    this.animator.tired += (tiredTarget - this.animator.tired) * dampFactor(3, dt);
    this.animator.mood += (communityLevels.mood - this.animator.mood) * dampFactor(1, dt);
    // The lightsaber takes the hand: whatever was held waits in the backpack meanwhile.
    this.hand.visible = !this.saber.group.visible && !this.quiet && !this.phoneOut;
    this.animator.holding = (this.hand.children.length > 0 && this.hand.visible) || this.saber.on;
    this.animator.thrust = this.jetpack.thrust;
    if (this.hasLookTarget) {
      const dx = this.lookTarget.x - this.renderPosition.x;
      const dz = this.lookTarget.z - this.renderPosition.z;
      const yaw = wrapAngle(Math.atan2(dx, dz) - this.facing);
      this.animator.lookYaw = Math.abs(yaw) < 2 ? yaw : 0;
      this.animator.lookPitch = clamp(-(this.lookTarget.y - (this.renderPosition.y + 0.6)) / Math.max(1, Math.hypot(dx, dz)), -0.4, 0.4);
    } else {
      this.animator.lookYaw = 0;
      this.animator.lookPitch = 0;
    }
    this.animator.update(dt, pose, hSpeed, this.velocity.y, this.turnRate);
    this.gliderRig.update(dt, this.flight.turnRate);
    this.jetpack.update(dt);
    this.saber.update(dt);
  }

  /** At the wheel or in the saddle: sit where the vehicle is drawn this frame (called once it has moved). */
  rideAlong(dt: number): void {
    const vehicle = this.vehicle;
    if (!vehicle) return;
    const { model, spec } = vehicle;
    this.renderPosition.copy(vehicle.renderPosition);
    if (spec.seat) {
      vehicle.seatPosition(this.mesh.position);
      this.mesh.rotation.copy(model.root.rotation);
      const crank = model.crank;
      this.animator.pedals = crank
        ? { angle: crank.node.rotation.x, y: crank.node.position.y - spec.seat.y - HIP_HEIGHT, z: crank.node.position.z - spec.seat.z, length: crank.length }
        : null;
      this.animator.update(dt, 'ride', Math.abs(vehicle.speed), 0);
    } else if (model.driver) {
      // In a car you sit behind the glass (looking out of your own eyes, the cockpit takes over).
      this.mesh.visible = !this.cameraYaw.firstPerson;
      this.mesh.position.copy(model.driver as THREE.Vector3).applyEuler(model.root.rotation).add(model.root.position);
      this.mesh.rotation.copy(model.root.rotation);
      this.animator.update(dt, 'sit', 0, 0);
    }
    this.gliderRig.update(dt, 0);
    this.jetpack.update(dt);
    this.saber.update(dt);
    this.sled.update(dt);
  }

  /** Instantly move (spawn, respawn, load, fast-travel later). */
  teleport(center: THREE.Vector3, facing = this.facing): void {
    this.stopGliding();
    this.curr.copy(center);
    this.prev.copy(center);
    this.renderPosition.copy(center);
    this.velocity.set(0, 0, 0);
    this.facing = facing;
    this.prevFacing = facing;
    this.mantle.cancel();
    this.locomotion.reset();
    this.actions.seat = null;
    this.actions.tumble = 0;
    this.mode = 'airborne';
    this.body.setTranslation(center, true);
    this.body.setNextKinematicTranslation(center);
  }

  respawn(): void {
    this.teleport(this.spawnCenter, Math.PI);
    this.engine.events.emit('player:respawn', { position: this.feetPosition() });
  }

  saveProvider(): SaveProvider {
    return {
      collect: () => this.saveOverride
        ? { x: this.saveOverride.x, y: this.saveOverride.y + CENTER_OFFSET + 0.05, z: this.saveOverride.z, facing: this.saveOverride.facing }
        : { x: this.curr.x, y: this.curr.y, z: this.curr.z, facing: this.facing },
      apply: (data) => {
        if (typeof data !== 'object' || data === null) return;
        const d = data as Record<string, unknown>;
        if (![d.x, d.y, d.z, d.facing].every(isFiniteNumber)) return;
        const x = d.x as number;
        const z = d.z as number;
        const limit = WORLD.halfSize - 20;
        if (Math.abs(x) > limit || Math.abs(z) > limit) return;
        // Never restore inside the ground (older saves predate the terrain).
        const y = Math.max(d.y as number, this.world.heightAt(x, z) + CENTER_OFFSET + 0.05);
        this.teleport(new THREE.Vector3(x, y, z), d.facing as number);
      },
    };
  }

  dispose(): void {
    this.offQuestDone();
    const physicsWorld = this.engine.physics.world;
    physicsWorld.removeCharacterController(this.controller);
    physicsWorld.removeRigidBody(this.body);
    this.gliderRig.dispose();
    this.jetpack.dispose();
    this.saber.dispose();
    this.sled.dispose();
    this.engine.scene.remove(this.mesh);
    this.figures.dispose();
    AssetRegistry.disposeGeometries(this.mesh);
  }

  /** Jumps (ground, double, glider), swimming float, gravity. Returns true if we left the ground this step. */
  private vertical(dt: number, grounded: boolean, swimming: boolean): boolean {
    if (swimming) {
      if (this.jumpBuffer > 0) {
        this.velocity.y = PLAYER.swimHopVelocity;
        this.jumpBuffer = 0;
        this.swimCooldown = 0.6;
        this.mode = 'airborne';
        this.engine.events.emit('player:water', { inWater: false });
        return true;
      }
      // Spring toward floating height: head above water, bobbing gently.
      const targetY = this.world.waterLevel - PLAYER.swimFloatDepth + CENTER_OFFSET;
      this.velocity.y = clamp((targetY - this.curr.y) * 4, -3, 3);
      return false;
    }
    if (this.jumpBuffer > 0 && this.coyote > 0) {
      // Running jumps go a little higher.
      const bonus = Math.min(1, Math.hypot(this.velocity.x, this.velocity.z) / PLAYER.sprintSpeed) * 0.8;
      this.velocity.y = PLAYER.jumpVelocity + bonus;
      this.jumpBuffer = 0;
      this.coyote = 0;
      this.cuttable = true;
      this.animator.jump();
      this.engine.events.emit('player:jump', { position: this.feetPosition() });
      return true;
    }
    if (!grounded && this.jumpBuffer > 0 && !this.jetpack.equipped) {
      const falling = !this.packedAway && this.velocity.y < -GLIDER.quickOpenFallSpeed;
      if (this.airJumps > 0 && !falling) {
        this.jumpBuffer = 0;
        this.airJumps = 0;
        this.cuttable = false;
        this.velocity.y = PLAYER.doubleJumpVelocity;
        this.animator.flip();
        this.engine.events.emit('player:doubleJump', { position: this.feetPosition() });
      } else if (!this.packedAway && this.clearance() > GLIDE_CLEARANCE) {
        this.jumpBuffer = 0;
        this.startGliding();
        return false;
      }
    }
    // Short hop: letting go of jump early cuts the rise.
    if (this.cuttable && !this.jumpHeld && this.velocity.y > 0) {
      this.velocity.y *= PLAYER.jumpCut;
      this.cuttable = false;
    }
    if (this.velocity.y <= 0) this.cuttable = false;
    this.velocity.y = Math.max(this.velocity.y - PHYSICS.gravity * dt, -PLAYER.maxFallSpeed);
    return false;
  }

  /**
   * Swinging on a web line: gravity pulls, the line keeps you on a circle
   * round the anchor (only pulling, never pushing, like a real rope), the
   * stick steers a little and a pump at the bottom keeps the swing going.
   * Bumping into a wall or touching down lets go.
   */
  private swingStep(dt: number): void {
    const s = this.swing;
    if (!s) return;
    this.jumpBuffer = 0;
    this.cuttable = false;
    const v = this.velocity;
    const c = this.curr;
    v.y -= PHYSICS.gravity * WEB.gravity * dt;
    // Steering and a pump in the direction you push (strongest at the bottom of the arc).
    const below = clamp((s.anchor.y - c.y) / s.length, 0, 1);
    v.x += this.wish.x * WEB.steer * (0.5 + below) * dt;
    v.z += this.wish.z * WEB.steer * (0.5 + below) * dt;
    // The rope: remove any speed away from the anchor once it's taut, and pull back what's past its length.
    const dx = c.x - s.anchor.x;
    const dy = c.y - s.anchor.y;
    const dz = c.z - s.anchor.z;
    const len = Math.hypot(dx, dy, dz);
    if (len > s.length && len > 1e-3) {
      const nx = dx / len;
      const ny = dy / len;
      const nz = dz / len;
      const out = v.x * nx + v.y * ny + v.z * nz;
      if (out > 0) {
        v.x -= nx * out;
        v.y -= ny * out;
        v.z -= nz * out;
      }
      const pull = Math.min(len - s.length, 2) / dt * 0.35;
      v.x -= nx * pull;
      v.y -= ny * pull;
      v.z -= nz * pull;
    }
    // A little air drag and a speed limit, so it stays controllable.
    const speed = Math.hypot(v.x, v.y, v.z);
    const k = speed > WEB.maxSpeed ? WEB.maxSpeed / speed : 1 - WEB.drag * dt;
    v.multiplyScalar(k);
    this.move(dt, false);
    // Touched down: the web lets go.
    if (this.mode === 'grounded') this.swing = null;
  }

  /** How much snow lies under our feet (0..1); none indoors. */
  private snowHere(): number {
    if (this.indoors) return 0;
    if (snowCover.value > 0.6 || this.curr.y < 30) return snowCover.value;
    return this.world.isSnowPeak(this.curr.x, this.curr.z) ? 1 : snowCover.value;
  }

  private toggleSled(): void {
    if (this.sled.on) {
      this.setSled(false);
      return;
    }
    if (this.quiet) {
      this.remindQuiet();
      return;
    }
    if (this.actions.locked || this.swing || (this.mode !== 'grounded' && this.mode !== 'airborne')) return;
    if (this.snowHere() < SLED.minSnow) {
      this.engine.events.emit('ui:toast', { icon: 'snow', text: 'sledNoSnow' });
      return;
    }
    this.setSled(true);
  }

  /** Enough snow here to go sledging? */
  get onSnow(): boolean {
    return this.snowHere() >= SLED.minSnow;
  }

  /** On or off the sledge, wherever you are. */
  setSledding(on: boolean): void {
    this.setSled(on);
  }

  /** Forget about climbing in or out, or walking somewhere by yourself. */
  halt(): void {
    this.board = null;
    this.autoWalk = null;
    this.collider.setEnabled(true);
  }

  private setSled(on: boolean): void {
    if (on === this.sled.on) return;
    this.sled.on = on;
    this.sledTurn = 0;
    this.slipFor = 0;
    this.locomotion.reset();
    if (on) {
      this.animator.dance(0);
      if (this.jetpack.equipped) this.jetpack.toggle();
      this.engine.events.emit('ui:toast', { icon: 'sled', text: 'sledOn' });
    }
    this.engine.prompts.set('sled', on ? this.engine.i18n.t('sledOff') : null, 'sled');
    this.engine.events.emit('player:sled', { on });
  }

  /**
   * Sledding: push off with your feet, steer where you point, pull back to brake; the hill does the rest. The
   * runners grip sideways, so the sled goes where its nose points, with a little drift.
   */
  private slide(dt: number, grounded: boolean): void {
    const sin = Math.sin(this.facing);
    const cos = Math.cos(this.facing);
    let v = this.velocity.x * sin + this.velocity.z * cos;
    let drift = this.velocity.x * cos - this.velocity.z * sin;
    const push = Math.hypot(this.wish.x, this.wish.z);
    let turn = 0;
    if (push > 0.15) {
      const err = wrapAngle(Math.atan2(this.wish.x, this.wish.z) - this.facing);
      if (Math.abs(err) > 2.2) v -= Math.sign(v) * Math.min(Math.abs(v), SLED.brake * dt);
      else {
        turn = clamp(err * 2, -SLED.turn, SLED.turn) * Math.min(1, 0.4 + Math.abs(v) / 6);
        if (grounded && Math.abs(err) < 1.3 && v < SLED.pushSpeed * push) v += SLED.pushAccel * dt;
      }
    }
    this.sledTurn += (turn - this.sledTurn) * dampFactor(5, dt);
    this.facing += this.sledTurn * dt;
    const reach = 0.9;
    const slope = (this.world.heightAt(this.curr.x + sin * reach, this.curr.z + cos * reach) - this.world.heightAt(this.curr.x - sin * reach, this.curr.z - cos * reach)) / (2 * reach);
    if (grounded) {
      v -= (9.8 * slope * dt) / Math.hypot(1, slope);
      v *= Math.exp(-(this.snowHere() < SLED.minSnow ? 1.5 : 0.09) * dt);
      v -= Math.sign(v) * Math.min(Math.abs(v), 0.45 * dt);
      drift *= Math.exp(-5 * dt);
    }
    v = clamp(v, -3, SLED.topSpeed);
    this.sled.pitch += (-Math.atan(clamp(slope, -1, 1)) - this.sled.pitch) * dampFactor(grounded ? 9 : 1.5, dt);
    const s = Math.sin(this.facing);
    const c = Math.cos(this.facing);
    this.velocity.x = s * v + c * drift;
    this.velocity.z = c * v - s * drift;
    let jumped = false;
    if (this.jumpBuffer > 0 && grounded) {
      this.velocity.y = SLED.hop;
      this.engine.events.emit('player:jump', { position: this.feetPosition() });
      jumped = true;
    } else this.velocity.y = Math.max(this.velocity.y - PHYSICS.gravity * dt, -PLAYER.maxFallSpeed);
    this.jumpBuffer = 0;
    this.sprinting = false;
    this.skidding = false;
    this.move(dt, jumped);
  }

  /** Grip under the feet: less on snow, and now and then (mostly running round a corner) they shoot away. */
  private footing(dt: number): number {
    this.slipPause = Math.max(0, this.slipPause - dt);
    const snow = this.snowHere();
    if (this.slipFor > 0) {
      this.slipFor = Math.max(0, this.slipFor - dt);
      if (this.slipFor === 0 && this.slipFalls) {
        this.actions.tumble = ACTIONS.tumbleTime;
        this.animator.tumble();
        this.engine.events.emit('player:tumble', { position: this.feetPosition() });
      }
      return 0.05;
    }
    if (snow < 0.2) return 1;
    const speed = Math.hypot(this.velocity.x, this.velocity.z);
    if (this.slipPause <= 0 && speed > 2.5 && !this.autoWalk) {
      const running = speed > PLAYER.walkSpeed + 0.5;
      const odds = !running ? SNOW_FEET.walking : this.skidding || Math.abs(this.turnRate) > 2.5 ? SNOW_FEET.turning : SNOW_FEET.running;
      if (Math.random() < odds * Math.min(1, snow * 1.5) * dt) this.slip();
    }
    return 1 - SNOW_FEET.loose * snow;
  }

  private slip(): void {
    this.slipFor = SNOW_FEET.slipTime;
    this.slipPause = SNOW_FEET.pause;
    this.slipFalls = Math.random() < SNOW_FEET.fall;
    this.engine.events.emit('player:slip', { position: this.feetPosition() });
    this.engine.events.emit('player:dust', { position: this.feetPosition(), amount: 0.6 });
  }

  private glide(dt: number): void {
    // Jump again folds the glider away (drop down on purpose).
    if (this.jumpBuffer > 0) {
      this.jumpBuffer = 0;
      this.stopGliding();
      this.mode = 'airborne';
      this.airJumps = 0;
      return;
    }
    const env = { heightAt: (x: number, z: number) => this.world.heightAt(x, z), waterLevel: this.world.waterLevel, thermals: this.thermals };
    this.facing = this.flight.step(dt, this.wish, this.runHeld, this.facing, this.velocity, this.curr, env);
    this.move(dt, false);
    if (this.mode !== 'gliding') return; // touched down (move() switched to grounded)
    if (this.flight.blocked(dt, Math.hypot(this.velocity.x, this.velocity.z))) {
      this.stopGliding();
      this.mode = 'airborne';
    }
  }

  /**
   * Jetpack flight: hold jump to fire (rise), let go to drift down gently;
   * steer freely, hold run for a faster boost. No thrust indoors (the
   * ceiling!) or with an empty tank; the tank refills on the ground.
   */
  private jetStep(dt: number): void {
    this.jumpBuffer = 0;
    this.cuttable = false;
    const ceiling = clamp((JETPACK.ceiling - (this.curr.y - CENTER_OFFSET)) / 30, 0, 1);
    const firing = this.jumpHeld && this.jetpack.fuel > 0 && !this.indoors;
    this.jetpack.firing = firing;
    const v = this.velocity;
    if (firing) v.y = Math.min(JETPACK.maxRise * ceiling + 0.5, v.y + JETPACK.thrust * ceiling * dt);
    else v.y = Math.max(v.y - PHYSICS.gravity * dt, -JETPACK.maxFall);
    // Steering: like walking, but faster and floatier.
    const speed = this.runHeld ? JETPACK.boostSpeed : JETPACK.flySpeed;
    const dx = this.wish.x * speed - v.x;
    const dz = this.wish.z * speed - v.z;
    const diff = Math.hypot(dx, dz);
    const k = diff > JETPACK.airAccel * dt ? (JETPACK.airAccel * dt) / diff : 1;
    v.x += dx * k;
    v.z += dz * k;
    this.move(dt, false);
  }

  private toggleJetpack(): void {
    const on = this.jetpack.toggle();
    if (on) this.stopGliding();
    this.engine.events.emit('player:jetpack', { on });
    this.engine.events.emit('ui:toast', { icon: 'jump', text: on ? 'jetpackOn' : 'jetpackOff' });
  }

  private startGliding(): void {
    this.mode = 'gliding';
    this.flight.start(this.velocity);
    this.gliderRig.setOpen(true);
    this.engine.events.emit('player:glide', { open: true });
    if (!this.gliderTipShown) {
      this.gliderTipShown = true;
      this.engine.events.emit('ui:toast', { icon: 'glider', text: 'gliderOpen' });
    }
  }

  private stopGliding(): void {
    this.setSled(false);
    this.foldGlider();
  }

  private foldGlider(): void {
    this.jetpack.firing = false;
    if (!this.flight.active) return;
    this.flight.stop();
    this.gliderRig.setOpen(false);
    this.engine.events.emit('player:glide', { open: false });
  }

  /** Stamina bookkeeping; tells everyone when the explorer runs out of puff (and recovers). */
  private stamina(dt: number, effort: 0 | 1 | 2 | 3): void {
    const flip = this.actions.update(dt, effort);
    if (flip === 'tired') {
      this.engine.events.emit('player:tired', { tired: true });
      this.engine.events.emit('ui:toast', { icon: 'run', text: 'tired' });
    } else if (flip === 'rested') {
      this.engine.events.emit('player:tired', { tired: false });
    }
  }

  /** Air below the feet (to the ground or the water surface). */
  private clearance(): number {
    if (this.indoors) return 0;
    const ground = Math.max(this.world.heightAt(this.curr.x, this.curr.z), this.world.waterLevel);
    return this.curr.y - CENTER_OFFSET - ground;
  }

  /** Let Rapier resolve collisions, steps and slopes, then update grounded state. */
  /**
   * Running into moving things: a traffic car (a box) makes the explorer
   * bounce off and tumble (cartoon stars, no harm); a person (a capsule)
   * gets a startled reaction from the crowd system.
   */
  private checkBumps(): void {
    const speed = Math.hypot(this.velocity.x, this.velocity.z);
    if (this.bumpCooldown > 0 || speed < 3 || this.actions.tumble > 0) return;
    const R = this.engine.physics.R;
    for (let i = 0; i < this.controller.numComputedCollisions(); i++) {
      const hit = this.controller.computedCollision(i);
      const collider = hit?.collider;
      const body = collider?.parent();
      if (!collider || !body || !body.isKinematic()) continue;
      const p = body.translation();
      this.bumpCooldown = 1;
      if (collider.shape.type === R.ShapeType.Cuboid && speed > 5.5 && this.mode === 'grounded') {
        // Boing: bounce back, fall flat, see stars, get up.
        const away = Math.atan2(this.curr.x - p.x, this.curr.z - p.z);
        this.velocity.set(Math.sin(away) * 3.5, 3.2, Math.cos(away) * 3.5);
        this.actions.tumble = ACTIONS.tumbleTime;
        this.animator.tumble();
        const feet = this.feetPosition();
        this.engine.events.emit('player:tumble', { position: feet });
        this.engine.events.emit('vehicle:bump', { x: feet.x, y: feet.y + 0.6, z: feet.z, strength: speed });
      } else if (collider.shape.type !== R.ShapeType.Cuboid) {
        this.engine.events.emit('player:bumpPerson', { position: { x: p.x, y: p.y, z: p.z }, speed });
      }
      return;
    }
  }

  private move(dt: number, jumped: boolean): void {
    this.desired.copy(this.velocity).multiplyScalar(dt);
    const moved = moveSafely(this.controller, this.collider, this.desired);
    this.curr.x += moved.x;
    this.curr.y += moved.y;
    this.curr.z += moved.z;

    this.checkBumps();
    // Blocked by a wall: shed the velocity we couldn't use so we don't "stick".
    const wantedH = Math.hypot(this.desired.x, this.desired.z);
    if (wantedH > 1e-5 && Math.hypot(moved.x, moved.z) < wantedH * 0.9) {
      this.velocity.x = moved.x / dt;
      this.velocity.z = moved.z / dt;
    }
    // Bumped head on a ceiling.
    if (this.desired.y > 0 && moved.y < this.desired.y * 0.5) this.velocity.y = 0;

    if (this.mode !== 'swimming') {
      const grounded = this.controller.computedGrounded() && !jumped && this.velocity.y <= 0;
      if (grounded && this.mode !== 'grounded') this.touchDown();
      if (grounded) this.velocity.y = 0;
      else if (this.mode === 'grounded') this.mode = 'airborne';
      if (grounded) this.mode = 'grounded';
    }
    this.body.setNextKinematicTranslation(this.curr);
  }

  /** Landing: squash, or a roll after a big drop (keeping the momentum). */
  private touchDown(): void {
    const impact = -this.velocity.y;
    const wasGliding = this.mode === 'gliding';
    this.foldGlider();
    const roll = !wasGliding && !this.sled.on && impact > PLAYER.rollImpact;
    if (roll) this.animator.roll();
    else this.animator.land(wasGliding ? Math.min(impact, 5) : impact);
    this.engine.events.emit('player:land', { impactSpeed: impact, position: this.feetPosition(), roll });
  }

  /** Dust from skids and sprinting feet. */
  private dust(dt: number): void {
    if (this.mode !== 'grounded') return;
    this.stepTimer -= dt;
    if (this.stepTimer > 0) return;
    if (this.sled.on) {
      this.stepTimer = 0.09;
      if (Math.hypot(this.velocity.x, this.velocity.z) > 2.5) this.engine.events.emit('player:dust', { position: this.feetPosition(), amount: 0.35 });
    } else if (this.skidding) {
      this.stepTimer = 0.07;
      this.engine.events.emit('player:dust', { position: this.feetPosition(), amount: 0.6 });
    } else if (this.sprinting) {
      this.stepTimer = 0.27;
      this.engine.events.emit('player:dust', { position: this.feetPosition(), amount: 0.25 });
    }
  }

  /** Enter or leave swimming based on water depth above the feet (with hysteresis). */
  private updateWaterState(): void {
    const depth = this.world.waterLevel - (this.curr.y - CENTER_OFFSET);
    const swimming = this.mode === 'swimming';
    const shouldSwim = swimming
      ? depth > PLAYER.swimExitDepth
      : depth > PLAYER.swimEnterDepth && (this.swimCooldown === 0 || this.velocity.y < 0);
    if (shouldSwim === swimming) return;
    this.stopGliding();
    this.mode = shouldSwim ? 'swimming' : 'airborne';
    if (shouldSwim) this.velocity.y *= 0.3; // soft splash-down
    this.engine.events.emit('player:water', { inWater: shouldSwim });
  }

  /** Recover gently from anything that would drop the explorer out of the world. */
  private safetyNet(): void {
    if (this.curr.y < PLAYER.respawnBelowY) {
      this.respawn();
      return;
    }
    const ground = this.world.heightAt(this.curr.x, this.curr.z);
    if (this.curr.y - CENTER_OFFSET < ground - 1.5) {
      this.curr.y = ground + CENTER_OFFSET + 0.05;
      this.velocity.y = 0;
      this.body.setNextKinematicTranslation(this.curr);
    }
  }

  private feetPosition(): { x: number; y: number; z: number } {
    return { x: this.curr.x, y: this.curr.y - CENTER_OFFSET, z: this.curr.z };
  }

  private tryClimb(minHeight: number, maxHeight: number): boolean {
    // Probe where the child is steering, or straight ahead if they're not.
    if (this.wish.lengthSq() > 0.04) this.probeDir.copy(this.wish).normalize();
    else this.probeDir.set(Math.sin(this.facing), 0, Math.cos(this.facing));
    this.feet.set(this.curr.x, this.curr.y - CENTER_OFFSET, this.curr.z);

    const ledge = probeLedge(this.engine.physics, this.feet, this.probeDir, minHeight, maxHeight, this.collider);
    if (!ledge) return false;

    const target = new THREE.Vector3(ledge.top.x, ledge.top.y + CENTER_OFFSET + 0.02, ledge.top.z);
    this.stopGliding();
    this.mantle.start(this.curr, target, PLAYER.climbDuration);
    this.mode = 'climbing';
    this.velocity.set(0, 0, 0);
    this.jumpBuffer = 0;
    this.airJumps = 1;
    this.facing = Math.atan2(this.probeDir.x, this.probeDir.z);
    this.engine.events.emit('player:climb', { height: ledge.height });
    this.mantle.step(PHYSICS.fixedDt, this.curr);
    this.body.setNextKinematicTranslation(this.curr);
    return true;
  }
}
