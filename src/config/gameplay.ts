/**
 * Tunable gameplay constants. Everything a designer might tweak lives here,
 * so systems never hard-code magic numbers.
 */

export const PHYSICS = {
  /** Fixed simulation step (60 Hz). Rendering runs at whatever rate the display allows. */
  fixedDt: 1 / 60,
  /** Max fixed steps per rendered frame; prevents a "spiral of death" on slow devices. */
  maxSubSteps: 5,
  /** Slightly stronger than Earth gravity: jumps feel snappy and cartoony. */
  gravity: 22,
} as const;

export const PLAYER = {
  /** Capsule: total height = 2 * (halfHeight + radius) = 1.4 m (child-sized explorer). */
  radius: 0.3,
  halfHeight: 0.4,
  walkSpeed: 4.5,
  /** In church you walk at this share of the normal pace. */
  churchPace: 0.42,
  runSpeed: 8.5,
  /** Keep running straight for sprintDelay seconds and the explorer breaks into a sprint. */
  sprintSpeed: 10.5,
  sprintDelay: 1.2,
  groundAccel: 34,
  /** Braking is quicker than speeding up, so stops feel crisp. */
  groundDecel: 46,
  airAccel: 12,
  /** Reversing direction at speed first skids to a stop (a short, dusty slide). */
  skidMinSpeed: 6,
  skidAccel: 20,
  /** v²/2g ≈ 1.38 m jump height with gravity 22. */
  jumpVelocity: 7.8,
  /** Letting go of jump early cuts the rise (short hops vs. full jumps). */
  jumpCut: 0.5,
  /** One extra jump in the air, with a somersault. */
  doubleJumpVelocity: 7.2,
  /** Landing faster than this turns into a forward roll (never any damage). */
  rollImpact: 13,
  maxFallSpeed: 30,
  /** Forgiving timings: jump still works shortly after leaving a ledge / shortly before landing. */
  coyoteTime: 0.12,
  jumpBuffer: 0.15,
  turnSharpness: 12,
  /** Steps up to this height are climbed automatically while walking. */
  autoStepHeight: 0.45,
  maxSlopeClimbDeg: 45,
  minSlopeSlideDeg: 50,
  /** Ledges in this height range (above the feet) can be climbed by pressing jump. */
  climbMinHeight: 0.45,
  climbMaxHeight: 1.35,
  climbDuration: 0.45,
  /** Safety net: falling below this height respawns the player gently. */
  respawnBelowY: -40,

  /** Swimming starts when water is this deep above the feet, and ends below swimExitDepth. */
  swimEnterDepth: 1.0,
  swimExitDepth: 0.8,
  /** While swimming the feet float this far below the surface (head stays above water). */
  swimFloatDepth: 1.1,
  swimSpeed: 3.2,
  swimFastSpeed: 4.8,
  swimAccel: 10,
  /** A jump out of the water, e.g. to hop onto a river bank. */
  swimHopVelocity: 6,
} as const;

/** Paraglider: open with a third jump press in the air (after the double jump), or while falling. */
export const GLIDER = {
  trimSpeed: 9,
  diveSpeed: 13.5,
  /** Sink rates (m/s): trim glide, diving (hold run), and extra per rad/s of turning. */
  trimSink: 1.5,
  diveSink: 4.2,
  turnSink: 0.7,
  maxTurnRate: 0.85,
  maxRidgeLift: 0.7,
  /** Flying straight through rising air only slows the sink by this much (m/s), so the flight stays level. */
  floatLift: 0.7,
  /** Circling in a thermal climbs: the most lift it gives (m/s), and the turn rate (rad/s) that counts as circling. */
  climbLift: 3.8,
  circleRate: 0.4,
  /** Soft altitude ceiling (m above sea level). */
  ceiling: 330,
  /** Falling faster than this, one jump press opens the glider straight away. */
  quickOpenFallSpeed: 6,
} as const;

/** Sledding (type "slee"): speeds in m/s, accelerations in m/s², turning in rad/s. */
export const SLED = {
  /** Snow needed to get on, and the little that still lets you stay on (0..1). */
  minSnow: 0.25,
  leaveSnow: 0.12,
  /** Pushing with your feet gets you this far; the rest comes from the hill. */
  pushSpeed: 7,
  pushAccel: 4.5,
  topSpeed: 18,
  brake: 9,
  turn: 1.5,
  hop: 5,
} as const;

/** Walking on snow: how much grip is lost, and the odds (per second) of slipping. */
export const SNOW_FEET = {
  loose: 0.5,
  walking: 0.012,
  running: 0.1,
  turning: 0.4,
  /** A slip lasts this long; this share of them ends on your bottom; then no other for a while. */
  slipTime: 0.95,
  fall: 0.35,
  pause: 6,
} as const;

/** Jetpack: J puts it on; hold jump in the air to fly. Fuel refills on the ground. */
/** Web swinging (the web-hero powers). */
export const WEB = {
  /** How far a web line reaches (m), and the shortest / preferred line. */
  range: 60,
  minLength: 6,
  preferred: 24,
  /** Launch from the ground (m/s up), the hop when you let go, reeling in (m/s). */
  launch: 10,
  releaseHop: 3,
  reelSpeed: 7,
  /** Gravity scale on the line (a little floaty), steering push (m/s²), drag (1/s) and top speed (m/s). */
  gravity: 0.9,
  steer: 10,
  drag: 0.05,
  maxSpeed: 32,
  /** Where an open-sky line attaches when there's nothing to hit (parks): this far ahead and up. */
  skyReach: 26,
} as const;

export const JETPACK = {
  /** Upward push while thrusting (m/s², on top of cancelling gravity). */
  thrust: 16,
  maxRise: 9,
  /** Falling is gentle with the jetpack on (it puffs to slow you). */
  maxFall: 12,
  /** Horizontal flying speed (hold Shift for the faster one) and air steering. */
  flySpeed: 9,
  boostSpeed: 15,
  airAccel: 16,
  /** Seconds of thrust on a full tank, and seconds on the ground to refill it. */
  burnTime: 10,
  refillTime: 3,
  /** Soft altitude ceiling (m above sea level). */
  ceiling: 320,
} as const;

/** The lightsaber easter egg: three jumps in a row on a park's secret stone. */
export const SABER = {
  /** Reach of the secret stone (m) and the time allowed for the three jumps. */
  stoneRadius: 2.4,
  jumpWindow: 4,
  colors: [0x3fa7ff, 0x4dff6a, 0xb07bff, 0xffd23f, 0xff5a4f] as readonly number[],
} as const;

export const CAMERA = {
  fov: 60,
  near: 0.1,
  far: 1200,
  minDistance: 2.5,
  maxDistance: 12,
  defaultDistance: 6,
  /** Pitch in radians; positive looks down on the player from above. */
  minPitch: -0.3,
  maxPitch: 1.25,
  defaultPitch: 0.35,
  /** Focus point height above the capsule center (roughly the explorer's head). */
  focusHeight: 0.75,
  followSharpness: 12,
  /** After this many seconds without manual look input, the camera drifts behind the player. */
  autoAlignDelay: 2,
  autoAlignSharpness: 1.5,
  collisionPadding: 0.3,
  minCollisionDistance: 0.6,
  /** First person: a wider lens, a near plane close enough for your own hands, and looking almost straight up or down. */
  fpFov: 72,
  fpNear: 0.04,
  fpMinPitch: -1.4,
  fpMaxPitch: 1.45,
} as const;

export const INPUT = {
  mouseSensitivity: 0.0025,
  touchLookSensitivity: 0.006,
  /** Radians per second at full right-stick deflection. */
  stickLookSpeed: 2.6,
  stickDeadzone: 0.18,
  wheelZoomScale: 0.01,
  keyZoomSpeed: 6,
  /** Metres the camera moves per pixel the fingers pinch. */
  pinchZoomScale: 0.022,
  /** Touch joystick deflection beyond this fraction switches from walking to running. */
  touchRunThreshold: 0.85,
} as const;

export const SAVE = {
  dbName: 'wonder-city-explorers',
  storeName: 'saves',
  slot: 'slot1',
  version: 1,
  autosaveSeconds: 30,
} as const;

export const RENDER = {
  maxPixelRatio: 1.5,
  /** Half-size (m) of the orthographic shadow frustum that follows the player. */
  shadowExtent: 70,
  /** Fog ends just inside the streamed radius (3 chunks ≈ 384 m) so chunks never pop in visibly. */
  fogNear: 170,
  fogFar: 420,
} as const;
