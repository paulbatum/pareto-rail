import {
  Color,
  DirectionalLight,
  FogExp2,
  Group,
  HemisphereLight,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PerspectiveCamera,
  PointLight,
  Quaternion,
  Scene,
  Vector3,
} from 'three';
import type { CameraFeelRig, CameraFeelShakeOptions } from '../../../engine/camera-feel';
import { mulberry32 } from '../../../engine/rng';
import { createPendingVisualRecords } from '../../../engine/visual-kit';
import type { EventBus } from '../../../events';
import { breaker, CLAMP_DROP, CLAMP_RADIUS } from '../breaker';
import { climbedAt, climbSpeedAt, rigPoseAt, SKYHOOK_CLIMB_LENGTH, type RigPose } from '../gameplay';
import {
  BAR,
  BREAKOUT_TIME,
  CONTACT_TIME,
  DOCK_TIME,
  LIGHTNING_STRIKES,
  SKYHOOK_WSIC_RUN_DURATION,
  bar,
} from '../timing';
import { createBreakerBody, type BreakerBody } from './breaker-body';
import { createEffects, createLightningBolt, type Effects } from './effects';
import { createEnemyKit, type EnemyKit } from './enemies';
import { BAY_MOUTH, createClimberCar, createStationDock, createTether, type ClimberCar, type StationDock, type Tether } from './hardware';
import { createLetterMesh } from './letters';
import { createMarkerKit, type MarkerKit } from './markers';
import {
  BONE,
  CARBON,
  CLOUD_SHADOW,
  CLOUD_TOP,
  DENY_RED,
  EYE_HOT,
  GUNMETAL,
  HAZARD,
  HAZARD_HOT,
  hdr,
  HULL_WHITE,
  LAMP_WARM,
  LIMB_GLOW,
  OCEAN,
  PANEL_GREY,
  SKY_KEYS,
  TILE_WHITE,
  TRACER,
  TRACER_CORE,
  WRECK_DARK,
  WRECK_RED,
  WRECK_RUST,
  type SkyKey,
} from './palette';
import { flashAmount, flashColor } from './post-fx';
import { createSkyDome, createSkyUniforms, createStarField, type SkyUniforms } from './sky';
import { createPuffField, createStreakField, type PuffSpec } from './weather';

// Spine: palette use and event choreography. Everything atmospheric is read
// from SKY_KEYS by climb time; everything the fight does to the picture is in
// installVisualEventHandlers. Construction lives in the leaf files.

export type RunPhase = 'attract' | 'running' | 'ended';

export type VisualContext = {
  camera: PerspectiveCamera;
  elapsed: number;
  runTime: number;
  phase: RunPhase;
};

type EnemyRecord = {
  id: number;
  kind: string;
  mesh: Group;
  bornAt: number;
  radius: number;
  baseScale: number;
  bracket: Group | null;
  bracketAt: number;
  locks: number;
  marker: Group | null;
  punch: number;
  deniedUntil: number;
};

type ProjectileRecord = { mesh: Object3D; trailAt: number };

// ---- tuning -------------------------------------------------------------------------

const DECK_CLIMB = climbedAt(BREAKOUT_TIME);
/** Sun direction in rig axes: above, to the right, and behind the camera, so the hardware faces us lit. */
const SUN_DIRECTION = new Vector3(0.6, 0.5, -0.62).normalize();
const KILL_COLORS: Record<string, Color[]> = {
  kite: [WRECK_RED, WRECK_RED, BONE, WRECK_DARK],
  spinner: [WRECK_RED, WRECK_DARK, BONE],
  latcher: [WRECK_RED, WRECK_RUST, WRECK_DARK],
  picker: [GUNMETAL, TILE_WHITE, WRECK_RED, WRECK_DARK],
  bolt: [WRECK_DARK, WRECK_RED],
  clamp: [WRECK_RED, WRECK_RUST, BONE, WRECK_DARK],
  breaker: [WRECK_RED, WRECK_RUST, WRECK_DARK, BONE],
};
/** The Breaker's own targets are drawn large: they are engaged from a hundred metres out. */
const TARGET_SCALE: Record<string, number> = { clamp: 1.7, breaker: 1.8 };
const SMOKE_DARK = new Color(0.05, 0.05, 0.055);
const SPARK = hdr(TRACER, 2.4);
const SPARK_WHITE = hdr(TRACER_CORE, 2.6);
const LOCK_FLASH = hdr(HULL_WHITE, 1.3);
const CAMERA_SHAKE: CameraFeelShakeOptions = {
  decay: 2.4,
  maxTrauma: 1.6,
  pitchDegrees: 0.5,
  yawDegrees: 0.4,
  rollDegrees: 0.9,
  frequency: 9,
  smoothing: 22,
};

// ---- module state ---------------------------------------------------------------------

type Environment = {
  rig: Group;
  tetherRoot: Group;
  skyUniforms: SkyUniforms;
  stars: ReturnType<typeof createStarField>;
  dome: Mesh;
  tether: Tether;
  car: ClimberCar;
  station: StationDock;
  body: BreakerBody;
  rain: ReturnType<typeof createStreakField>;
  ice: ReturnType<typeof createStreakField>;
  cutterSparks: ReturnType<typeof createStreakField>;
  wisps: ReturnType<typeof createPuffField>;
  towers: ReturnType<typeof createPuffField>;
  cirrus: ReturnType<typeof createPuffField>;
  effects: Effects;
  bolt: ReturnType<typeof createLightningBolt>;
  hemisphere: HemisphereLight;
  sun: DirectionalLight;
  flashLight: PointLight;
  fog: FogExp2;
  adornments: Group;
};

let environment: Environment | null = null;
let enemyKit: EnemyKit | null = null;
let markerKit: MarkerKit | null = null;
let feel: CameraFeelRig | null = null;
const rng = mulberry32(0x5c1f00c);

let now = 0;
let envTime = 0;
let phase: RunPhase = 'attract';
let beatPulse = 0;
let downbeatPulse = 0;
let lightning = 0;
let boltUntil = -1;
let nextStrike = 0;
let lastBeatAt = -10;
let attractStrikeAt = 4;
let tetherShake = 0;
let carDamage = 0;
let carHitPulse = 0;
let breakerHeat = 0;
let breakerJaw = 0;
let breakerLastStep = -1;
let breakerDeathAt = -1;
let breakerGone = false;
let bossFlash = 0;
let fovEnd = 0;
let fovKickPending = false;
let dockedPulse = 0;
let lastRunTime = 0;

const pose: RigPose = { tilt: 0, tetherOut: 0, carUp: 0 };
const skyColors = SKY_KEYS.map((key) => ({
  zenith: new Color(key.zenith),
  horizon: new Color(key.horizon),
  fog: new Color(key.fog),
  hemiSky: new Color(key.hemiSky),
  hemiGround: new Color(key.hemiGround),
}));
const sky = {
  zenith: new Color(),
  horizon: new Color(),
  fog: new Color(),
  hemiSky: new Color(),
  hemiGround: new Color(),
  fogDensity: 0,
  planet: 0,
  dip: 0,
  overcast: 1,
  stars: 0,
  limbGlow: 0,
  storm: 1,
  sun: 0,
  hemi: 1,
  air: 1,
};
const scratch = new Vector3();
const scratchB = new Vector3();
const scratchColor = new Color();
const facing = new Quaternion();

// createEnemyMesh() has no id; the runner emits `spawn` right after calling
// it, so pairing a queue with spawn events links mesh to id.
const enemyRecords = createPendingVisualRecords<{ mesh: Group; kind: string }, EnemyRecord, [number]>({
  createRecord: (pending, id) => ({
    id,
    kind: pending.kind,
    mesh: pending.mesh,
    bornAt: now,
    radius: ((pending.mesh.userData.radius as number | undefined) ?? 1.5) * (TARGET_SCALE[pending.kind] ?? 1),
    baseScale: TARGET_SCALE[pending.kind] ?? 1,
    bracket: null,
    bracketAt: 0,
    locks: 0,
    marker: null,
    punch: 0,
    deniedUntil: -1,
  }),
  disposeRecord: (record) => releaseAdornments(record),
});
const projectileRecords = createPendingVisualRecords<ProjectileRecord, ProjectileRecord>({
  createRecord: (record) => record,
});

function releaseAdornments(record: EnemyRecord) {
  record.bracket?.removeFromParent();
  record.bracket = null;
  record.marker?.removeFromParent();
  record.marker = null;
}

/** World → rig space (effects simulate relative to the camera). */
function toRig(world: Vector3, target = new Vector3()) {
  return environment ? target.copy(world).sub(environment.rig.position) : target.copy(world);
}

// ---- environment ---------------------------------------------------------------------

export function createEnvironment(scene: Scene, camera: PerspectiveCamera) {
  // The station is visible from over a kilometre out; open the frustum for it.
  camera.near = 0.2;
  camera.far = 4200;
  camera.updateProjectionMatrix();

  const fog = new FogExp2(SKY_KEYS[0].fog, SKY_KEYS[0].fogDensity);
  scene.fog = fog;
  scene.background = null;

  const rig = new Group();
  rig.name = 'skyhook-rig';
  scene.add(rig);

  const skyUniforms = createSkyUniforms();
  const dome = createSkyDome(skyUniforms, { ocean: OCEAN, cloud: CLOUD_TOP, cloudShadow: CLOUD_SHADOW, limbGlow: LIMB_GLOW });
  const stars = createStarField(mulberry32(71), 620, skyUniforms.limb);
  rig.add(dome, stars.group);

  const hardware = {
    white: HULL_WHITE,
    grey: PANEL_GREY,
    carbon: CARBON,
    hazard: HAZARD,
    radiator: new Color(0x1f2c3d),
    lamp: hdr(LAMP_WARM, 1.5),
    beacon: hdr(HAZARD_HOT, 2.4),
  };
  const tetherRoot = new Group();
  rig.add(tetherRoot);
  const tether = createTether(hardware, { collarSpacing: 38, collarCount: 16, ringSpacing: 228, ringCount: 3 });
  const car = createClimberCar(hardware);
  const station = createStationDock(hardware);
  station.group.visible = false;
  const body = createBreakerBody({ red: WRECK_RED, rust: WRECK_RUST, dark: WRECK_DARK, bone: BONE, eye: hdr(EYE_HOT, 2.4), torch: hdr(HAZARD_HOT, 1.6) });
  body.group.visible = false;
  tetherRoot.add(tether.group, car.group, station.group, body.group);

  // Rain in the weather; sunlit ice and dust above it; cutter sparks down the
  // tether once something is chewing on it.
  const rain = createStreakField(mulberry32(11), { count: 900, radius: [3, 48], span: 74, below: 26, slant: 0.07, center: [0, -14] });
  const ice = createStreakField(mulberry32(12), { count: 240, radius: [5, 64], span: 220, below: 70, slant: 0, center: [0, -16] });
  const cutterSparks = createStreakField(mulberry32(13), { count: 150, radius: [0.5, 3.4], span: 150, below: 34, slant: 0 });
  rig.add(rain.lines, ice.lines);
  tetherRoot.add(cutterSparks.lines);

  const wispRng = mulberry32(21);
  const wispSpecs: PuffSpec[] = Array.from({ length: 64 }, () => {
    const angle = wispRng() * Math.PI * 2;
    const radius = 7 + wispRng() * 52;
    return {
      x: Math.cos(angle) * radius,
      y: -12 + Math.sin(angle) * radius * 0.9,
      height: wispRng() * 170,
      width: 9 + wispRng() * 22,
      tall: 5 + wispRng() * 10,
      shade: 0.3 + wispRng() * 0.7,
    };
  });
  const wisps = createPuffField({ specs: wispSpecs, wrap: { span: 170, below: 55 } });

  // Cumulus tops standing out of the deck: the first thing to fall away.
  const towerRng = mulberry32(22);
  const towerSpecs: PuffSpec[] = Array.from({ length: 11 }, (_unused, index) => {
    const angle = -Math.PI / 2 + (towerRng() - 0.5) * Math.PI * 1.5;
    const radius = 70 + towerRng() * 380;
    return {
      x: Math.cos(angle) * radius,
      y: Math.sin(angle) * radius,
      height: DECK_CLIMB + (index < 6 ? 20 + towerRng() * 70 : -30 + towerRng() * 150) - radius * 0.1,
      width: 60 + towerRng() * 130,
      tall: 40 + towerRng() * 80,
      shade: 0.55 + towerRng() * 0.45,
    };
  });
  const towers = createPuffField({ specs: towerSpecs });

  // A cirrus sheet around bar 13: thin streaks at speed.
  const cirrusRng = mulberry32(23);
  const cirrusBase = climbedAt(bar(12.6));
  const cirrusSpecs: PuffSpec[] = Array.from({ length: 20 }, () => {
    const angle = -Math.PI / 2 + (cirrusRng() - 0.5) * Math.PI * 1.7;
    const radius = 40 + cirrusRng() * 260;
    return {
      x: Math.cos(angle) * radius,
      y: Math.sin(angle) * radius,
      height: cirrusBase + cirrusRng() * 420,
      width: 120 + cirrusRng() * 220,
      tall: 7 + cirrusRng() * 10,
      shade: 0.5 + cirrusRng() * 0.5,
    };
  });
  const cirrus = createPuffField({ specs: cirrusSpecs });
  rig.add(wisps.mesh, towers.mesh, cirrus.mesh);

  const effects = createEffects(mulberry32(31), { sparks: 420, debris: 110, smoke: 56, rings: 22, glints: 14 });
  rig.add(effects.group);
  const bolt = createLightningBolt(12);
  rig.add(bolt.mesh);

  const hemisphere = new HemisphereLight(0xffffff, 0x444444, 1);
  hemisphere.position.set(0, 0, -1); // "up" is -Z
  const sun = new DirectionalLight(0xfff4e6, 0);
  sun.position.copy(SUN_DIRECTION).multiplyScalar(100);
  const flashLight = new PointLight(0xffffff, 0, 0, 1.6);
  rig.add(hemisphere, sun, sun.target, flashLight);

  const adornments = new Group();
  adornments.name = 'adornments';
  adornments.userData.raildIgnoreOcclusion = true;
  scene.add(adornments);

  enemyKit = createEnemyKit({
    red: WRECK_RED,
    rust: WRECK_RUST,
    dark: WRECK_DARK,
    bone: BONE,
    gunmetal: GUNMETAL,
    tile: TILE_WHITE,
    eye: hdr(EYE_HOT, 2.6),
    eyeDim: hdr(EYE_HOT, 0.35),
    gas: hdr(HULL_WHITE, 1.2),
    coreHot: hdr(HAZARD_HOT, 1.25),
  });
  markerKit = createMarkerKit({
    stroke: hdr(HULL_WHITE, 1.15),
    keyline: CARBON,
    accent: hdr(HAZARD_HOT, 1.7),
    warn: hdr(HAZARD_HOT, 1.5),
    tracer: hdr(TRACER, 1.6),
    tracerCore: hdr(TRACER_CORE, 2.6),
  });

  environment = {
    rig, tetherRoot, skyUniforms, stars, dome, tether, car, station, body,
    rain, ice, cutterSparks, wisps, towers, cirrus, effects, bolt,
    hemisphere, sun, flashLight, fog, adornments,
  };
  rig.position.copy(camera.position);
  applyAtmosphere(0, 0);
  return rig;
}

export function bindCameraFeel(rigFeel: CameraFeelRig) {
  feel = rigFeel;
}

// ---- meshes the runner asks for ------------------------------------------------------

export function createEnemyMesh(kind: string, letter?: string) {
  const mesh = buildEnemyMesh(kind, letter);
  mesh.userData.kind = kind;
  mesh.scale.setScalar(0.001);
  enemyRecords.enqueue({ mesh, kind });
  return mesh;
}

function buildEnemyMesh(kind: string, letter?: string): Group {
  if (kind === 'letter' || !enemyKit) {
    return createLetterMesh(letter ?? 'A', {
      plate: CARBON,
      frame: PANEL_GREY,
      tileOff: new Color(0x2c3138),
      tileOn: hdr(HULL_WHITE, 1.05),
      hazard: HAZARD,
    });
  }
  switch (kind) {
    case 'kite':
      return enemyKit.createKite();
    case 'spinner':
      return enemyKit.createSpinner();
    case 'latcher':
      return enemyKit.createLatcher();
    case 'picker':
      return enemyKit.createPicker();
    case 'bolt':
      return enemyKit.createBolt();
    case 'clamp':
      return enemyKit.createClamp();
    case 'breaker':
      return enemyKit.createCore();
    default:
      return new Group(); // the director is never drawn
  }
}

export function setEnemyLocked(mesh: Object3D, locked: boolean) {
  mesh.userData.locked = locked;
  if (mesh.userData.isLetter) {
    const tiles = mesh.userData.tiles as MeshBasicMaterial;
    tiles.color.copy(locked ? hdr(HAZARD_HOT, 1.7) : hdr(HULL_WHITE, 1.05));
    mesh.userData.flipAt = now;
  }
}

export function setEnemyDenied(mesh: Object3D) {
  mesh.userData.deniedUntil = now + 0.5;
  if (!environment) return;
  environment.effects.spawnRing(toRig(mesh.position, scratch), { color: hdr(DENY_RED, 1.4), from: 2.4, to: 1.2, life: 0.32, thickness: 1 });
}

export function createProjectileMesh() {
  const mesh = markerKit ? markerKit.createTracer() : new Group();
  projectileRecords.enqueue({ mesh, trailAt: 0 });
  return mesh;
}

export function createReticle() {
  return markerKit ? markerKit.createReticle() : new Group();
}

export function setReticleActive(reticle: Object3D, active: boolean, lockCount: number) {
  const charge = reticle.userData.charge as Mesh[] | undefined;
  if (!charge) return;
  for (let i = 0; i < charge.length; i += 1) charge[i].visible = i < lockCount;
  (reticle.userData.chargeKey as Mesh).visible = lockCount > 0;
  // The sight tightens while the trigger is held and kicks on each new lock.
  const previous = (reticle.userData.lockCount as number | undefined) ?? 0;
  if (lockCount > previous) reticle.userData.kick = 1;
  reticle.userData.lockCount = lockCount;
  reticle.userData.active = active;
  const kick = ((reticle.userData.kick as number | undefined) ?? 0) * 0.86;
  reticle.userData.kick = kick;
  const squeeze = ((reticle.userData.squeeze as number | undefined) ?? 0) + ((active ? 1 : 0) - ((reticle.userData.squeeze as number | undefined) ?? 0)) * 0.25;
  reticle.userData.squeeze = squeeze;
  reticle.scale.setScalar(1 + kick * 0.3 + (lockCount >= 6 ? 0.12 + beatPulse * 0.06 : 0));
  const ticks = reticle.userData.ticks as Group;
  ticks.scale.setScalar(1.18 - squeeze * 0.2);
  ticks.rotation.z = (1 - squeeze) * (Math.PI / 4) + lockCount * (Math.PI / 12);
  (reticle.userData.accent as MeshBasicMaterial).color.copy(lockCount >= 6 ? hdr(TRACER_CORE, 2.2) : hdr(HAZARD_HOT, 1.7));
}

// ---- event choreography ---------------------------------------------------------------

export function installVisualEventHandlers(bus: EventBus, _scene: Scene) {
  bus.on('spawn', ({ enemyId, kind, worldPosition }) => {
    const record = enemyRecords.claim(enemyId, enemyId);
    if (!record || !environment) return;
    if (kind === 'letter' || kind === 'director') return;
    const at = toRig(worldPosition, scratch);
    if (kind === 'clamp') {
      // The clamps come live one at a time: a hard orange ping on each.
      environment.effects.spawnRing(at, { color: hdr(HAZARD_HOT, 1.8), from: 7, to: 2.6, life: 0.4, thickness: 1 });
      environment.effects.spawnGlint(at, hdr(EYE_HOT, 2.4), 3.5, 0.3);
    } else if (kind === 'breaker') {
      environment.effects.spawnRing(at, { color: hdr(HAZARD_HOT, 2.0), from: 12, to: 3, life: 0.6, thickness: 1 });
      environment.effects.burstSparks(at, SPARK, 30, 22, 0.8, 0.3);
      feel?.shake(0.7, CAMERA_SHAKE);
    } else if (kind === 'bolt') {
      environment.effects.spawnGlint(at, hdr(EYE_HOT, 2.2), 1.6, 0.22);
    } else if (kind === 'spinner' || kind === 'latcher') {
      attachMarker(record);
      environment.effects.spawnRing(at, { color: hdr(HAZARD_HOT, 1.4), from: 4.5, to: 1.6, life: 0.4 });
    } else {
      environment.effects.spawnRing(at, { color: hdr(WRECK_RED, 1.2), from: 0.6, to: 2.4, life: 0.3, opacity: 0.8 });
    }
  });

  bus.on('lock', ({ enemyId, worldPosition, lockCount }) => {
    const record = enemyRecords.get(enemyId);
    if (!environment || !markerKit) return;
    if (record) {
      record.locks += 1;
      if (!record.bracket) {
        record.bracket = markerKit.createLockBracket();
        environment.adornments.add(record.bracket);
      }
      record.bracketAt = now;
      const pips = record.bracket.userData.pips as Group[];
      for (let i = 0; i < pips.length; i += 1) pips[i].visible = i < record.locks && record.locks > 1;
      record.punch = Math.max(record.punch, 0.5);
    }
    // A hard white snap, bigger as the volley fills.
    environment.effects.spawnRing(toRig(worldPosition, scratch), {
      color: lockCount >= 6 ? hdr(HAZARD_HOT, 2) : LOCK_FLASH,
      from: 2.6 + lockCount * 0.25,
      to: 1.1,
      life: 0.16,
    });
    if (lockCount >= 6) feel?.kickFov(-1.2, { decay: 9 });
  });

  bus.on('unlock', ({ enemyId }) => {
    const record = enemyRecords.get(enemyId);
    if (!record) return;
    record.locks = 0;
    record.bracket?.removeFromParent();
    record.bracket = null;
  });

  bus.on('fire', ({ projectileId, worldPosition, volleySize, indexInVolley }) => {
    projectileRecords.claim(projectileId);
    if (!environment) return;
    const at = toRig(worldPosition, scratch);
    environment.effects.spawnGlint(at, SPARK_WHITE, 0.9, 0.09);
    environment.effects.burstSparks(at, SPARK, 3, 5, 0.16, 0.09);
    // Recoil: every round thumps the sight; a full volley kicks the camera.
    if (indexInVolley === 0) {
      feel?.kickFov(0.5 + volleySize * 0.28, { decay: 11 });
      if (volleySize >= 5) feel?.shake(0.28, CAMERA_SHAKE);
    }
  });

  bus.on('hit', ({ enemyId, projectileId, worldPosition, lethal }) => {
    projectileRecords.delete(projectileId);
    if (!environment) return;
    const at = toRig(worldPosition, scratch);
    environment.effects.spawnGlint(at, SPARK_WHITE, lethal ? 1.6 : 2.2, 0.12);
    environment.effects.burstSparks(at, SPARK, lethal ? 5 : 9, 12, 0.3, 0.12);
    const record = enemyRecords.get(enemyId);
    if (record && !lethal) {
      record.punch = 1;
      environment.effects.spawnRing(at, { color: SPARK_WHITE, from: record.radius * 0.6, to: record.radius * 1.5, life: 0.22 });
      if (record.kind === 'breaker' || record.kind === 'clamp') {
        feel?.shake(0.22, CAMERA_SHAKE);
        breakerHeat = Math.min(1.6, breakerHeat + 0.25);
      }
    }
  });

  bus.on('stage', ({ enemyId, worldPosition }) => {
    const record = enemyRecords.get(enemyId);
    if (!record || !environment || record.kind !== 'breaker') return;
    // First core break: the shutters slam, plating sprays, the whole thing recoils.
    const at = toRig(worldPosition, scratch);
    environment.effects.burstDebris(at, KILL_COLORS.breaker, 16, 20, 1.3, 2.0);
    environment.effects.burstSparks(at, SPARK, 40, 30, 0.9, 0.3);
    environment.effects.spawnRing(at, { color: hdr(HAZARD_HOT, 2), from: 3, to: 20, life: 0.6, thickness: 1 });
    feel?.shake(0.9, CAMERA_SHAKE);
    flash(0.22, 1.0, 0.72, 0.4);
    tetherShake = 1;
  });

  bus.on('kill', ({ enemyId, worldPosition }) => {
    const record = enemyRecords.get(enemyId);
    if (!record) return;
    if (environment && record.kind !== 'letter') explode(record, worldPosition);
    else if (environment) {
      const at = toRig(worldPosition, scratch);
      environment.effects.burstDebris(at, [HULL_WHITE, CARBON, HAZARD], 7, 7, 0.26, 0.7);
      environment.effects.spawnRing(at, { color: LOCK_FLASH, from: 0.8, to: 2.6, life: 0.3 });
    }
    enemyRecords.delete(enemyId, { dispose: true });
  });

  bus.on('miss', ({ enemyId, worldPosition }) => {
    const record = enemyRecords.get(enemyId);
    if (!record) return;
    if (environment && phase === 'running') {
      const at = toRig(worldPosition, scratch);
      if (record.kind === 'spinner' || record.kind === 'latcher' || record.kind === 'bolt' || record.mesh.userData.grappling) {
        // It got through: it bursts against the hull.
        environment.effects.burstSparks(at, SPARK, 22, 16, 0.6, 0.2);
        environment.effects.burstDebris(at, KILL_COLORS[record.kind] ?? KILL_COLORS.kite, 6, 9, 0.4, 1.0);
        environment.effects.spawnRing(at, { color: hdr(DENY_RED, 1.6), from: 1, to: 6, life: 0.4, thickness: 1 });
      } else if (record.kind === 'kite' || record.kind === 'picker') {
        // Fly-bys just leave: a thin wake where it went.
        environment.effects.spawnRing(at, { color: hdr(WRECK_RED, 0.9), from: 1.6, to: 0.4, life: 0.25, opacity: 0.5 });
      }
    }
    enemyRecords.delete(enemyId, { dispose: true });
  });

  bus.on('volley', ({ size, kills }) => {
    if (size >= 4 && kills === size) {
      // A clean big volley rings the whole frame for an instant.
      flash(size >= 6 ? 0.16 : 0.08, 1.0, 0.8, 0.55);
      if (size >= 6) feel?.shake(0.4, CAMERA_SHAKE);
    }
  });

  bus.on('beat', ({ isDownbeat, beatNumber }) => {
    beatPulse = 1;
    lastBeatAt = now;
    if (isDownbeat) downbeatPulse = 1;
    // Storm weather on the start screen: a strike on the last bar of every four.
    if (phase === 'attract' && beatNumber % 16 === 12) strikeLightning(0.75, beatNumber % 32 === 12 ? 1 : -1);
  });

  bus.on('playerhit', () => {
    carDamage += 1;
    carHitPulse = 1;
    feel?.shake(1.1, CAMERA_SHAKE);
    flash(0.3, 1.0, 0.42, 0.12);
    tetherShake = Math.max(tetherShake, 0.7);
    if (!environment) return;
    const car = environment.car;
    if (carDamage - 1 < car.scorches.length) car.scorches[carDamage - 1].visible = true;
    if (carDamage === 2 && car.panels[0].visible) blowPanel(car.panels[0]);
    if (carDamage === 4 && car.panels[1].visible) blowPanel(car.panels[1]);
    carRigPoint(scratch);
    environment.effects.burstSparks(scratch, SPARK, 34, 18, 0.7, 0.2);
    environment.effects.burstDebris(scratch, [HULL_WHITE, PANEL_GREY, HAZARD], 8, 11, 0.4, 1.2);
    environment.effects.spawnRing(scratch, { color: hdr(HAZARD_HOT, 1.8), from: 2, to: 9, life: 0.45, thickness: 1 });
  });

  bus.on('runstart', () => {
    phase = 'running';
    envTime = 0;
    lastRunTime = 0;
    enemyRecords.clear({ dispose: true, pending: true });
    projectileRecords.clear({ pending: true });
    environment?.effects.reset();
    nextStrike = 0;
    lightning = 0;
    tetherShake = 0;
    carDamage = 0;
    carHitPulse = 0;
    breakerHeat = 0;
    breakerJaw = 0;
    breakerLastStep = -1;
    breakerDeathAt = -1;
    breakerGone = false;
    bossFlash = 0;
    dockedPulse = 0;
    fovKickPending = true;
    flashAmount.value = 0;
    if (environment) {
      const car = environment.car;
      car.group.visible = true;
      for (const scorch of car.scorches) scorch.visible = false;
      for (const panel of car.panels) panel.visible = true;
      environment.body.group.visible = false;
      resetBreakerBody(environment.body);
    }
    feel?.restore();
  });

  bus.on('runend', ({ died }) => {
    phase = 'ended';
    if (died && environment) {
      // The car goes: one hard white frame, then wreckage on the wind.
      environment.car.group.visible = false;
      // Whatever was on the line goes with it, under the white frame: the replay
      // prompt must never sit inside the Breaker's hull.
      breakerGone = true;
      carRigPoint(scratch);
      environment.effects.burstDebris(scratch, [HULL_WHITE, PANEL_GREY, HAZARD, CARBON], 40, 24, 0.9, 2.6);
      environment.effects.burstSparks(scratch, SPARK, 90, 40, 1.2, 0.3);
      environment.effects.spawnRing(scratch, { color: SPARK_WHITE, from: 2, to: 40, life: 0.8, thickness: 1 });
      flash(0.9, 1, 0.9, 0.8);
    } else {
      dockedPulse = 1;
    }
  });
}

function attachMarker(record: EnemyRecord) {
  if (record.marker || !environment || !markerKit) return;
  record.marker = markerKit.createThreatMarker();
  environment.adornments.add(record.marker);
}

function blowPanel(panel: Mesh) {
  panel.visible = false;
  if (!environment) return;
  carRigPoint(scratchB);
  scratchB.add(panel.position);
  environment.effects.burstDebris(scratchB, [HULL_WHITE], 3, 8, 0.9, 1.6);
}

/** The car's position in rig space. */
function carRigPoint(target: Vector3) {
  return target.set(0, -pose.tetherOut, -pose.carUp);
}

function flash(amount: number, r: number, g: number, b: number) {
  if (amount < flashAmount.value) return;
  flashAmount.value = amount;
  flashColor.value.set(r, g, b);
}

function explode(record: EnemyRecord, worldPosition: Vector3) {
  if (!environment) return;
  const { effects } = environment;
  const at = toRig(worldPosition, scratch);
  const colors = KILL_COLORS[record.kind] ?? KILL_COLORS.kite;
  const size = record.radius;
  // In air the wreck is torn down the slipstream and leaves smoke; in vacuum
  // it just comes apart and keeps going.
  effects.burstDebris(at, colors, Math.round(5 + size * 2.5), 7 + size * 2, 0.22 + size * 0.14, 1.3);
  effects.burstSparks(at, SPARK, Math.round(8 + size * 4), 13, 0.5, 0.15);
  effects.spawnRing(at, { color: SPARK_WHITE, from: size * 0.5, to: size * 2.3, life: 0.28, opacity: 0.85 });
  effects.spawnGlint(at, SPARK_WHITE, size * 1.1, 0.14);
  if (sky.air > 0.25) effects.puffSmoke(at, SMOKE_DARK, size * 2.2, 0.9);

  if (record.kind === 'clamp') {
    // A leg lets go: big plates, a jolt through the tether, the Breaker slips.
    effects.burstDebris(at, colors, 16, 22, 1.1, 2.2, scratchB.set(0, 0, 14));
    effects.burstSparks(at, SPARK, 46, 30, 0.9, 0.28);
    effects.spawnRing(at, { color: hdr(HAZARD_HOT, 2), from: 2, to: 16, life: 0.5, thickness: 1 });
    feel?.shake(0.75, CAMERA_SHAKE);
    flash(0.14, 1, 0.75, 0.45);
    tetherShake = 1;
    breakerHeat = Math.min(1.6, breakerHeat + 0.5);
  } else if (record.kind === 'breaker') {
    breakerDeathAt = now;
    bossFlash = 1;
    feel?.shake(1.6, CAMERA_SHAKE);
    feel?.kickFov(7, { decay: 2.4 });
    flash(0.8, 1, 0.93, 0.82);
    tetherShake = 1.4;
    for (let i = 0; i < 5; i += 1) {
      scratchB.set((rng() - 0.5) * 12, (rng() - 0.5) * 12, (rng() - 0.5) * 8).add(at);
      effects.burstDebris(scratchB, colors, 14, 34, 1.6, 3.2, new Vector3((rng() - 0.5) * 10, -6 - rng() * 8, 30 + rng() * 40));
      effects.burstSparks(scratchB, i % 2 === 0 ? SPARK : SPARK_WHITE, 50, 46, 1.4, 0.34);
    }
    effects.spawnRing(at, { color: SPARK_WHITE, from: 4, to: 90, life: 1.1, thickness: 1 });
    effects.spawnRing(at, { color: hdr(HAZARD_HOT, 2.2), from: 3, to: 55, life: 0.8, thickness: 1 });
    effects.spawnRing(at, { color: SPARK_WHITE, from: 2, to: 30, life: 0.5 });
    effects.spawnGlint(at, SPARK_WHITE, 26, 0.6);
  } else if (record.kind === 'latcher' || record.kind === 'picker') {
    feel?.shake(0.16, CAMERA_SHAKE);
  }
}

function resetBreakerBody(body: BreakerBody) {
  for (const chunk of [body.hull, body.crown, body.jaw]) {
    chunk.position.set(0, 0, 0);
    chunk.rotation.set(0, 0, 0);
    chunk.visible = true;
  }
  for (const leg of body.legs) {
    leg.upper.visible = true;
    leg.fore.visible = true;
    leg.grip.visible = true;
  }
}

function strikeLightning(strength: number, side: number) {
  if (!environment) return;
  lightning = Math.max(lightning, strength);
  environment.skyUniforms.flashSide.value = side;
  // A ribbon far off to one side, from above the frame to below it.
  const x = side * (55 + rng() * 60);
  const y = -(70 + rng() * 80);
  scratch.set(x + (rng() - 0.5) * 30, y, -150);
  scratchB.set(x + (rng() - 0.5) * 50, y + 20, 70);
  environment.bolt.strike(rng, scratch, scratchB, 0.9, 26);
  environment.bolt.mesh.visible = true;
  boltUntil = now + 0.16;
  environment.flashLight.position.set(x * 0.4, y * 0.3, -30);
}

// ---- atmosphere ----------------------------------------------------------------------------

function sampleSky(barTime: number) {
  let index = 1;
  while (index < SKY_KEYS.length - 1 && barTime > SKY_KEYS[index].bar) index += 1;
  const a = SKY_KEYS[index - 1];
  const b = SKY_KEYS[index];
  const ca = skyColors[index - 1];
  const cb = skyColors[index];
  const t = MathUtils.clamp((barTime - a.bar) / Math.max(0.0001, b.bar - a.bar), 0, 1);
  sky.zenith.copy(ca.zenith).lerp(cb.zenith, t);
  sky.horizon.copy(ca.horizon).lerp(cb.horizon, t);
  sky.fog.copy(ca.fog).lerp(cb.fog, t);
  sky.hemiSky.copy(ca.hemiSky).lerp(cb.hemiSky, t);
  sky.hemiGround.copy(ca.hemiGround).lerp(cb.hemiGround, t);
  const mixNumber = (key: keyof SkyKey) => MathUtils.lerp(a[key], b[key], t);
  sky.fogDensity = mixNumber('fogDensity');
  sky.planet = mixNumber('planet');
  sky.dip = mixNumber('dip');
  sky.overcast = mixNumber('overcast');
  sky.stars = mixNumber('stars');
  sky.limbGlow = mixNumber('limbGlow');
  sky.storm = mixNumber('storm');
  sky.sun = mixNumber('sun');
  sky.hemi = mixNumber('hemi');
  sky.air = mixNumber('air');
}

function applyAtmosphere(time: number, dt: number) {
  if (!environment) return;
  const { skyUniforms, fog, hemisphere, sun, flashLight, stars } = environment;
  sampleSky(time / BAR);
  const climbed = climbedAt(time);

  // Inside the dock the sky is gone: warm bay light takes over.
  const remaining = SKYHOOK_CLIMB_LENGTH - climbed;
  const indoors = phase === 'attract' ? 0 : MathUtils.clamp(1 - (remaining - 8) / (BAY_MOUTH - 8), 0, 1);

  skyUniforms.zenith.value.set(sky.zenith.r, sky.zenith.g, sky.zenith.b);
  skyUniforms.horizon.value.set(sky.horizon.r, sky.horizon.g, sky.horizon.b);
  skyUniforms.murk.value.set(sky.fog.r * 0.8, sky.fog.g * 0.8, sky.fog.b * 0.8);
  skyUniforms.limb.value = -Math.sin(MathUtils.degToRad(sky.dip));
  skyUniforms.limbGlow.value = sky.limbGlow;
  skyUniforms.planet.value = sky.planet;
  skyUniforms.overcast.value = sky.overcast;
  skyUniforms.storm.value = sky.storm;
  const above = Math.max(0, climbed - DECK_CLIMB);
  // The pattern below shrinks with altitude but levels off before it turns to pixel noise.
  skyUniforms.altitude.value = Math.max(4, 7200 * (1 - Math.exp(-above / 2600)));
  skyUniforms.detail.value = MathUtils.clamp(1.6 - above / 2200, 0.25, 1);
  skyUniforms.ceiling.value = Math.max(30, DECK_CLIMB - climbed + 30);
  skyUniforms.drift.value = now * 0.03;
  skyUniforms.flash.value = lightning;
  stars.brightness.value = sky.stars;

  fog.color.copy(sky.fog);
  fog.density = sky.fogDensity;

  hemisphere.color.copy(sky.hemiSky).lerp(scratchColor.copy(LAMP_WARM), indoors);
  hemisphere.groundColor.copy(sky.hemiGround).lerp(scratchColor.copy(LAMP_WARM).multiplyScalar(0.6), indoors);
  hemisphere.intensity = MathUtils.lerp(sky.hemi, 1.15, indoors) + lightning * 2.2;
  sun.intensity = sky.sun * (1 - indoors);
  flashLight.intensity = lightning * 900 + bossFlash * 6000;
  if (bossFlash > 0) flashLight.position.set(0, -pose.tetherOut + 4, -pose.carUp - breaker.height);
  lightning = Math.max(0, lightning - dt * (lightning > 0.5 ? 9 : 3.2));
  bossFlash = Math.max(0, bossFlash - dt * 1.8);
}

// ---- per-frame --------------------------------------------------------------------------------

export function updateVisuals(dt: number, context: VisualContext) {
  now = context.elapsed;
  phase = context.phase;
  if (!environment) return;
  const env = environment;
  const { camera } = context;

  if (phase === 'running') {
    envTime = context.runTime;
    lastRunTime = context.runTime;
  } else if (phase === 'attract') {
    envTime = 0;
  } else {
    envTime = lastRunTime;
  }
  const time = envTime;
  rigPoseAt(time, pose);
  // On the pad the storm still blows: idle drift keeps the weather moving.
  const idle = phase === 'attract' ? now * 5 : 0;
  const climbed = climbedAt(time) + idle;
  const speed = phase === 'running' ? climbSpeedAt(time) : phase === 'attract' ? 5 : 0;
  const stretch = 1 + speed * 0.014;

  beatPulse = Math.max(0, beatPulse - dt * 4.5);
  downbeatPulse = Math.max(0, downbeatPulse - dt * 2.4);
  carHitPulse = Math.max(0, carHitPulse - dt * 1.6);
  tetherShake = Math.max(0, tetherShake - dt * 1.7);
  flashAmount.value = Math.max(0, flashAmount.value - dt * (flashAmount.value > 0.5 ? 2.6 : 1.5));

  // --- scored weather ---
  if (phase === 'running') {
    while (nextStrike < LIGHTNING_STRIKES.length && time >= bar(LIGHTNING_STRIKES[nextStrike][0])) {
      const [, strength, side] = LIGHTNING_STRIKES[nextStrike];
      strikeLightning(strength, side);
      nextStrike += 1;
    }
    // The deck itself: whiteout going in, a hard kick coming out.
    const untilDeck = BREAKOUT_TIME - time;
    if (untilDeck > 0 && untilDeck < 0.7) flash((1 - untilDeck / 0.7) * 0.3, 0.86, 0.9, 0.95);
    if (fovKickPending && time >= BREAKOUT_TIME) {
      fovKickPending = false;
      feel?.kickFov(9, { decay: 1.9 });
      feel?.shake(0.6, CAMERA_SHAKE);
      flash(0.5, 0.9, 0.95, 1.0);
    }
  } else if (phase === 'attract' && now - lastBeatAt > 3 && now > attractStrikeAt) {
    // No transport yet (audio not unlocked): strike on a loose timer instead.
    strikeLightning(0.7, rng() > 0.5 ? 1 : -1);
    attractStrikeAt = now + 4 + rng() * 5;
  }
  if (boltUntil > 0) {
    env.bolt.material.color.setRGB(2.4, 2.5, 2.9);
    env.bolt.material.opacity = now < boltUntil ? (Math.sin(now * 90) > -0.3 ? 1 : 0.3) : 0;
    if (now >= boltUntil) {
      env.bolt.mesh.visible = false;
      boltUntil = -1;
    }
  }

  env.rig.position.copy(camera.position);
  facing.copy(camera.quaternion);
  applyAtmosphere(time, dt);

  // --- tether, car ---
  const shakeX = Math.sin(now * 47) * tetherShake * 0.16;
  env.tetherRoot.position.set(shakeX, -pose.tetherOut, 0);
  // The Breaker strips the line as it comes: no collars survive above its lowest grip.
  const stripped = breaker.active && breakerDeathAt < 0 && phase !== 'attract' ? pose.carUp + breaker.height - 30 : Infinity;
  env.tether.update(climbed, stretch, stripped);
  const car = env.car;
  const hum = Math.sin(now * 31) * 0.012 + carHitPulse * Math.sin(now * 60) * 0.1;
  car.group.position.set(hum, 0, -pose.carUp);
  car.group.rotation.z = carHitPulse * Math.sin(now * 38) * 0.03;
  // Beacons flash on the beat; once the hull is hurt they stutter.
  const stutter = carDamage >= 3 ? (Math.sin(now * 24) > 0 ? 1 : 0.2) : 1;
  car.beacons.color.copy(HAZARD_HOT).multiplyScalar((0.35 + beatPulse * 2.6) * stutter);
  car.strobe.color.copy(LAMP_WARM).multiplyScalar(0.3 + downbeatPulse * 2.6);
  car.cabin.color.copy(LAMP_WARM).multiplyScalar(carDamage >= 4 ? 0.3 + Math.max(0, Math.sin(now * 17)) : 1.3);
  if (car.group.visible && carDamage > 0 && phase === 'running') {
    // Damage vents: sparks always, smoke while there is air to carry it.
    const rate = carDamage * 5 * dt;
    if (rng() < rate) {
      const vent = car.vents[Math.floor(rng() * Math.min(car.vents.length, carDamage))];
      carRigPoint(scratch).add(vent);
      env.effects.burstSparks(scratch, SPARK, 2, 6, 0.4, 0.1);
      if (sky.air > 0.2) env.effects.puffSmoke(scratch, SMOKE_DARK, 1.2 + rng(), 0.8);
    }
  }

  // --- station ---
  const remaining = SKYHOOK_CLIMB_LENGTH - climbedAt(time);
  const station = env.station;
  // The station stays dark behind the Breaker; it shows itself once the line is clear.
  const stationVisible = phase !== 'attract' && remaining < 1900 && (breaker.killedAt >= 0 || time > DOCK_TIME - 0.2);
  station.group.visible = stationVisible;
  if (stationVisible) {
    station.group.position.set(0, 0, -(pose.carUp + remaining));
    station.setOpen(MathUtils.smootherstep(1 - (remaining - 110) / 520, 0, 1));
    const arrive = MathUtils.clamp(1 - remaining / 1900, 0, 1);
    const settle = time >= SKYHOOK_WSIC_RUN_DURATION - 0.05 ? 1 : 0;
    station.rimLights.color.copy(LAMP_WARM).multiplyScalar(0.6 + arrive * 1.6 + beatPulse * 0.3 * (1 - settle));
    station.guideLights.color.copy(LAMP_WARM).multiplyScalar(0.9 + arrive * 0.5 + dockedPulse * 1.2);
  }
  dockedPulse = Math.max(0, dockedPulse - dt * 0.7);

  // --- the Breaker ---
  updateBreaker(dt, time);

  // --- weather ---
  const storm = sky.storm;
  env.rain.offset.value = climbed + now * 26;
  env.rain.length.value = 1.3 + speed * 0.05;
  env.rain.opacity.value = storm * 0.5;
  env.rain.color.value.set(0.62, 0.68, 0.76);
  env.rain.lines.visible = storm > 0.02;
  const iceAmount = sky.planet * (0.1 + sky.air * 0.5 + (breaker.active && breakerDeathAt < 0 ? 0.22 : 0));
  env.ice.offset.value = climbed;
  env.ice.length.value = Math.max(0.6, speed * 0.04);
  env.ice.opacity.value = iceAmount;
  env.ice.color.value.set(1.5, 1.55, 1.7);
  env.ice.lines.visible = iceAmount > 0.01;
  env.cutterSparks.offset.value = climbed * 0.55 + now * 30;
  env.cutterSparks.length.value = 2.6;
  env.cutterSparks.opacity.value = Math.min(1, breakerHeat) * (breaker.active && breakerDeathAt < 0 ? 1 : 0);
  env.cutterSparks.color.value.set(2.6, 1.3, 0.35);
  env.cutterSparks.lines.visible = env.cutterSparks.opacity.value > 0.01;

  env.wisps.mesh.visible = storm > 0.02;
  if (env.wisps.mesh.visible) {
    env.wisps.opacity.value = storm * 0.55;
    env.wisps.lit.value.set(sky.horizon.r * 1.5 + lightning * 0.5, sky.horizon.g * 1.5 + lightning * 0.55, sky.horizon.b * 1.5 + lightning * 0.65);
    env.wisps.shadow.value.set(sky.zenith.r * 0.6, sky.zenith.g * 0.6, sky.zenith.b * 0.6);
    env.wisps.update(climbed, 1 + speed * 0.02, facing);
  }
  const towersVisible = time > BREAKOUT_TIME - 0.6 && climbed < DECK_CLIMB + 1500;
  env.towers.mesh.visible = towersVisible;
  if (towersVisible) {
    env.towers.opacity.value = MathUtils.clamp((time - (BREAKOUT_TIME - 0.5)) * 2, 0, 0.85);
    env.towers.lit.value.set(0.68, 0.71, 0.76);
    env.towers.shadow.value.set(0.22, 0.3, 0.48);
    env.towers.update(climbed, 1, facing);
  }
  const cirrusVisible = time > bar(11.5) && time < bar(17.5);
  env.cirrus.mesh.visible = cirrusVisible;
  if (cirrusVisible) {
    env.cirrus.opacity.value = 0.55;
    env.cirrus.lit.value.set(0.78, 0.82, 0.88);
    env.cirrus.shadow.value.set(0.55, 0.65, 0.82);
    env.cirrus.update(climbed, 1, facing);
  }

  env.effects.update(dt, { air: sky.air, climbSpeed: speed, facing });
  updateEnemies(dt, camera);
  updateProjectiles();
}

function updateBreaker(dt: number, time: number) {
  if (!environment) return;
  const { body, effects } = environment;
  const active = breaker.active && phase !== 'attract' && !breakerGone;
  if (!active) {
    body.group.visible = false;
    return;
  }
  body.group.visible = true;
  body.group.position.set(0, 0, -(pose.carUp + breaker.height));
  breakerHeat = Math.max(breaker.armed ? 0.55 : 0.3, breakerHeat - dt * 0.5);
  breakerJaw += ((breaker.coreOpen ? 1 : 0) - breakerJaw) * Math.min(1, dt * 7);

  if (breakerDeathAt >= 0) {
    // Torn apart: the three chunks tumble down past the car and are gone.
    const since = now - breakerDeathAt;
    const fall = since * since * 46 + since * 12;
    const chunks = [body.hull, body.crown, body.jaw];
    chunks.forEach((chunk, index) => {
      const spread = index - 1;
      chunk.position.set(spread * since * 9, -since * (7 + index * 4), fall * (0.85 + index * 0.2));
      chunk.rotation.set(since * (0.7 + index * 0.4), since * (0.5 - index * 0.6), since * spread * 0.8);
      chunk.visible = since < 4;
    });
    for (const leg of body.legs) {
      leg.upper.visible = false;
      leg.fore.visible = false;
      leg.grip.visible = false;
    }
    if (since < 1.2 && rng() < dt * 30) {
      scratch.set((rng() - 0.5) * 14, -pose.tetherOut + (rng() - 0.5) * 10, -(pose.carUp + breaker.height) + fall * 0.9);
      effects.burstSparks(scratch, rng() > 0.5 ? SPARK : SPARK_WHITE, 12, 26, 0.9, 0.3);
    }
    return;
  }

  body.pose({
    yaw: breaker.yaw,
    stepPhase: breaker.stepPhase,
    stepIndex: breaker.stepIndex,
    clampAlive: breaker.clampAlive,
    clampRadius: CLAMP_RADIUS,
    clampDrop: CLAMP_DROP,
    jaw: breakerJaw,
    heat: breakerHeat,
    time: now,
  });

  // Every step is a blow on the tether: a jolt, a spray from the cutter.
  if (breaker.stepIndex !== breakerLastStep && time > CONTACT_TIME + 0.2) {
    breakerLastStep = breaker.stepIndex;
    const near = MathUtils.clamp(1 - breaker.height / 260, 0, 1);
    tetherShake = Math.max(tetherShake, 0.25 + near * 0.6);
    feel?.shake(0.08 + near * near * 0.34, CAMERA_SHAKE);
    breakerHeat = Math.min(1.6, breakerHeat + 0.3);
    scratch.set(0, -pose.tetherOut, -(pose.carUp + breaker.height) + 3.4);
    effects.burstSparks(scratch, SPARK, 10 + Math.round(near * 14), 12, 0.9, 0.22, scratchB.set(0, 0, 26));
  }
  // The moment it latches on, far above.
  if (time >= CONTACT_TIME && time < CONTACT_TIME + 0.1 && tetherShake < 1.2) {
    tetherShake = 1.5;
    feel?.shake(0.9, CAMERA_SHAKE);
  }
  if (breaker.reachedAt >= 0) breakerHeat = 1.6;
}

function updateEnemies(dt: number, camera: PerspectiveCamera) {
  if (!environment || !enemyKit) return;
  for (const record of enemyRecords.values()) {
    const mesh = record.mesh;
    const age = now - record.bornAt;
    record.punch = Math.max(0, record.punch - dt * 6);
    const denied = ((mesh.userData.deniedUntil as number | undefined) ?? -1) > now;
    const grow = Math.min(1, age / 0.22);
    const pop = 1 + Math.sin(grow * Math.PI) * 0.25;
    let scale = grow * pop * (1 + record.punch * 0.22) * record.baseScale;

    switch (record.kind) {
      case 'letter': {
        // Flip-dot tiles settle with a tick when a letter is locked.
        const flipAge = now - ((mesh.userData.flipAt as number | undefined) ?? -10);
        const tiles = mesh.userData.tilesMesh as Mesh;
        tiles.scale.z = 1 + Math.max(0, 1 - flipAge * 7) * 2.2;
        const frame = mesh.userData.frame as MeshBasicMaterial;
        frame.color.copy(denied ? hdr(DENY_RED, 1.6) : mesh.userData.locked ? hdr(HAZARD_HOT, 1.5) : PANEL_GREY);
        if (denied) {
          (mesh.userData.tiles as MeshBasicMaterial).color.copy(hdr(DENY_RED, 1.5));
          mesh.position.addScaledVector(scratch.set(1, 0, 0).applyQuaternion(camera.quaternion), Math.sin(now * 70) * 0.07);
        } else if (!mesh.userData.locked) {
          (mesh.userData.tiles as MeshBasicMaterial).color.copy(hdr(HULL_WHITE, 1.05));
        }
        break;
      }
      case 'kite': {
        const wings = mesh.userData.wings as Group[];
        const telegraph = (mesh.userData.telegraph as number | undefined) ?? 0;
        // Sailcloth working in the gusts; wings fold flat for the stoop.
        const flap = 0.2 + Math.sin(now * 7 + record.id * 1.7) * 0.14 * (1 - telegraph) - telegraph * 0.45;
        wings[0].rotation.z = flap;
        wings[1].rotation.z = -flap;
        if (telegraph > 0) attachMarker(record);
        break;
      }
      case 'latcher': {
        // Inchworm: stretch on the lunge, bunch on the hold.
        const stepPhase = (mesh.userData.stepPhase as number | undefined) ?? 0;
        const body = mesh.userData.body as Group;
        const lunge = Math.max(0, 1 - stepPhase / 0.42);
        body.scale.set(1 - lunge * 0.12, 1 - lunge * 0.1, 1 + lunge * 0.4);
        break;
      }
      case 'picker': {
        const burn = (mesh.userData.burn as number | undefined) ?? 0;
        const puffs = mesh.userData.puffs as Mesh[];
        for (const puff of puffs) puff.scale.setScalar(Math.max(0.001, burn * (0.8 + Math.sin(now * 80 + record.id) * 0.2)));
        const charge = (mesh.userData.charge as number | undefined) ?? 0;
        const lamp = mesh.userData.lamp as Mesh;
        lamp.scale.setScalar(1 + charge * 1.2 + (charge > 0 ? Math.sin(now * 40) * 0.2 : 0));
        if (mesh.userData.grappling) attachMarker(record);
        break;
      }
      case 'bolt': {
        const armed = mesh.userData.armed !== false;
        if (armed) attachMarker(record);
        const halo = mesh.userData.halo as Mesh;
        halo.quaternion.copy(mesh.quaternion).invert().multiply(camera.quaternion);
        halo.scale.setScalar(armed ? 1 + Math.sin(now * 18) * 0.25 : 0.6);
        break;
      }
      case 'clamp': {
        scale *= 1 + beatPulse * 0.05;
        break;
      }
      case 'breaker': {
        const shutters = mesh.userData.shutters as Group[];
        const open = breakerJaw;
        for (const shutter of shutters) {
          const angle = shutter.userData.angle as number;
          shutter.position.set(Math.cos(angle) * open * 2.3, Math.sin(angle) * open * 2.3, 0);
        }
        const sphere = mesh.userData.sphere as Mesh;
        sphere.scale.setScalar(1 + Math.sin(now * 9) * 0.04 + record.punch * 0.12);
        break;
      }
      default:
        break;
    }
    if (record.kind !== 'letter' && denied) mesh.position.x += Math.sin(now * 70) * 0.08;
    mesh.scale.setScalar(Math.max(0.001, scale));

    // Lock bracket: snaps in from wide and a quarter-turn off, then rides the target.
    if (record.bracket) {
      const since = now - record.bracketAt;
      const snap = Math.min(1, since / 0.11);
      const eased = 1 - (1 - snap) ** 3;
      const size = record.radius * (1.9 - eased * 0.75);
      record.bracket.position.copy(mesh.position);
      record.bracket.quaternion.copy(camera.quaternion);
      const frame = record.bracket.userData.frame as Group;
      frame.rotation.z = (1 - eased) * (Math.PI / 4);
      frame.scale.setScalar(size);
      const pips = record.bracket.userData.pips as Group[];
      for (let i = 0; i < pips.length; i += 1) {
        pips[i].position.set((i - (record.locks - 1) / 2) * 0.42, size + 0.42, 0);
      }
      const stroke = record.bracket.userData.stroke as MeshBasicMaterial;
      stroke.color.copy(denied ? hdr(DENY_RED, 1.6) : hdr(HULL_WHITE, 1.15 + (1 - eased) * 1.2));
    }
    if (record.marker) {
      const urgency = (mesh.userData.urgency as number | undefined) ?? 0.4;
      record.marker.position.copy(mesh.position);
      record.marker.quaternion.copy(camera.quaternion);
      const beat = 1 + beatPulse * (0.12 + urgency * 0.2);
      record.marker.scale.setScalar(record.radius * 1.45 * beat);
      record.marker.visible = !record.bracket;
    }
  }
}

function updateProjectiles() {
  if (!environment) return;
  for (const record of projectileRecords.values()) {
    if (!record.mesh.parent) continue;
    if (now - record.trailAt < 0.022) continue;
    record.trailAt = now;
    environment.effects.burstSparks(toRig(record.mesh.position, scratch), SPARK, 1, 1.2, 0.2, 0.1);
  }
}

// ---- camera ------------------------------------------------------------------------------------

/** Called from the runner's camera hook after the rig tilt: FOV follows the climb speed. */
export function updateCameraFeel(dt: number, runTime: number) {
  if (!feel) return;
  const speed = climbSpeedAt(runTime);
  fovEnd = MathUtils.clamp((speed - 60) / 90, 0, 1) * 5 * (runTime > DOCK_TIME ? MathUtils.clamp(speed / 150, 0, 1) : 1);
  feel.setFovOffset(fovEnd, { response: 3 });
  feel.update(dt, { shake: CAMERA_SHAKE });
}

/** Outside a run the runner owns the camera; just let the FOV settle back. */
export function relaxCameraFeel(dt: number) {
  if (!feel) return;
  fovEnd *= Math.exp(-4 * dt);
  feel.setFovOffset(fovEnd, { response: 6 });
  feel.update(dt, { shake: CAMERA_SHAKE });
}

export function disposeVisuals() {
  enemyRecords.clear({ dispose: true, pending: true });
  projectileRecords.clear({ pending: true });
  environment = null;
  enemyKit = null;
  markerKit = null;
  feel = null;
}
