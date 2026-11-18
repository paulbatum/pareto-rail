import {
  CircleGeometry,
  Color,
  DoubleSide,
  Group,
  MathUtils,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  OctahedronGeometry,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  RingGeometry,
  Scene,
  Vector3,
} from 'three';
import type { CameraFeelRig, CameraFeelShakeOptions } from '../../../engine/camera-feel';
import { colorForLockCount, MAX_LOCKS } from '../../../engine/locks';
import {
  configureAdditiveMaterial,
  createAdditiveBasicMaterial,
  createAdornmentSlot,
  createPendingVisualRecords,
} from '../../../engine/visual-kit';
import type { EventBus } from '../../../events';
import { flightCorkscrewAmount, flightRollAt, flightSpeedAt } from '../flight';
import { GENERATOR_COUNT } from '../flagship';
import {
  BROADSIDE_DURATION,
  CATAPULT_TIME,
  FINALE_TIME,
  FLANK_TIME,
  TRENCH_TIME,
  bar,
} from '../timing';
import { PULLOUT } from './battlefield';
import { createCockpit, type Cockpit } from './cockpit';
import {
  burstSparks,
  createEffects,
  dropTrail,
  resetEffects,
  spawnBeam,
  spawnFireball,
  spawnGlint,
  spawnRing,
  updateEffects,
} from './effects';
import {
  createBoltMesh,
  createCoreMesh,
  createDartMesh,
  createGeneratorMesh,
  createGunshipMesh,
  createTurretMesh,
  createWeaverMesh,
  type EnemyColors,
  type TintPart,
} from './enemies';
import { createEnvironmentInternal, type Environment } from './environment';
import { createLetterMesh, setLetterState, type LetterColors } from './letters';
import { CRIMSON, CYAN, DEEP_CYAN, DENY, GOLD, hdr, ICE, LOCK_GRADIENT, MOLTEN, OBSIDIAN, WHITE_HOT } from './palette';
import { damageUniform, flashColorUniform, flashUniform, letterboxUniform } from './post-fx';

// Visual spine: palette assignments and event choreography. The world is
// built by the leaves (environment, fleet, enemies, effects); this file
// decides what every gameplay event looks like and runs the camera.

export type VisualContext = {
  scene: Scene;
  camera: PerspectiveCamera;
  elapsed: number;
  runTime: number;
  running: boolean;
  feel: CameraFeelRig;
};

export type CameraEffectsContext = {
  camera: PerspectiveCamera;
  runTime: number;
  dt: number;
  feel: CameraFeelRig;
};

type EnemyRecord = {
  mesh: Group;
  kind: string;
  bornAt: number | null;
  lockRing: Group | null;
};

type ProjectileRecord = { mesh: Object3D };

// ---- palette assignments -----------------------------------------------------------------

// Hostiles: lifted obsidian (so the silhouette holds against open space),
// molten edges, crimson eyes and engines.
const ENEMY_COLORS: EnemyColors = {
  fill: new Color(0.02, 0.016, 0.028),
  edge: hdr(MOLTEN, 1.7),
  core: hdr(CRIMSON, 2.3),
  engine: hdr(new Color(1.0, 0.22, 0.1), 1.5),
  hot: hdr(WHITE_HOT, 2.1),
  shield: new Color(1.0, 0.24, 0.3),
};

const LETTER_COLORS: LetterColors = {
  board: new Color(0.012, 0.03, 0.06),
  fill: ICE.clone().multiplyScalar(0.92),
  edge: hdr(CYAN, 1.5),
  lockedFill: GOLD.clone().multiplyScalar(0.95),
  lockedEdge: hdr(WHITE_HOT, 1.7),
  deniedFill: new Color(0.5, 0.05, 0.08),
  deniedEdge: hdr(DENY, 1.7),
};

const LOCKED_FILL = DEEP_CYAN.clone().multiplyScalar(0.5);
const LOCKED_EDGE = hdr(ICE, 1.8);
const LOCKED_CORE = hdr(CYAN, 2.4);
const DENIED_FILL = new Color(0.34, 0.02, 0.04);
const DENIED_EDGE = hdr(DENY, 1.9);

const FLASH_CYAN = new Vector3(0.45, 0.85, 1.0);
const FLASH_GOLD = new Vector3(1.0, 0.82, 0.55);
const FLASH_CRIMSON = new Vector3(1.0, 0.1, 0.14);
const FLASH_WHITE = new Vector3(1.0, 0.96, 0.9);

const SHAKE: CameraFeelShakeOptions = {
  decay: 2.8,
  maxTrauma: 2,
  pitchDegrees: 0.42,
  yawDegrees: 0.34,
  rollDegrees: 0.9,
  frequency: 9,
  smoothing: 22,
};

// Kinds that live in the camera's frame leave their debris moving with the
// fight; emplacements leave theirs behind on the hull.
const PACED_KINDS = new Set(['dart', 'weaver', 'gunship', 'bolt']);

// ---- module state ------------------------------------------------------------------------

let environment: Environment | null = null;
let cockpit: Cockpit | null = null;
let reticleRef: Group | null = null;
let feelRef: CameraFeelRig | null = null;
let elapsedNow = 0;
let beatEnergy = 0;
let surge = 0;
let fovOffset = 0;
let lastRunTime = -1;
let generatorsKilled = 0;
let hullAlarm = 0;
let reticleKick = 0;
let runningNow = false;
const cameraVelocity = new Vector3();
const lastCameraPosition = new Vector3();
let hasLastCameraPosition = false;

type Cinema = { startedAt: number; won: boolean };
let cinema: Cinema | null = null;
const CUT_DELAY = 0.16;
const cinemaMatrix = new Matrix4();
const cinemaLook = new Quaternion();
const cinemaRest = new Quaternion();
const cinemaPosition = new Vector3();
const cinemaTarget = new Vector3();
const WORLD_UP = new Vector3(0, 1, 0);

const lockRings = createAdornmentSlot<EnemyRecord, Group>({
  get: (record) => record.lockRing,
  set: (record, ring) => {
    record.lockRing = ring;
  },
  // Bracket geometry is shared between locks; only the materials are theirs to free.
  disposeAdornment: (ring) => {
    ring.traverse((child) => {
      const material = (child as Mesh).material as MeshBasicMaterial | undefined;
      material?.dispose();
    });
  },
});

// createEnemyMesh() has no id, but the runner emits `spawn` synchronously
// right after calling it — pairing a queue with spawn events links the two.
const enemyRecords = createPendingVisualRecords<Group, EnemyRecord, [string]>({
  createRecord: (mesh, kind) => ({ mesh, kind, bornAt: null, lockRing: null }),
  disposeRecord: (record) => lockRings.detach(record),
});
const projectileRecords = createPendingVisualRecords<ProjectileRecord, ProjectileRecord>({
  createRecord: (record) => record,
});

export function createEnvironment(scene: Scene) {
  environment = createEnvironmentInternal(scene);
  createEffects(scene);
  // The fighter's wing cannons: pale home-fleet plating with a cyan sight line.
  cockpit = createCockpit({
    hull: new Color(0.3, 0.36, 0.44),
    shade: new Color(0.1, 0.125, 0.165),
    lamp: hdr(CYAN, 1.25),
    muzzle: hdr(CYAN, 1),
  });
  scene.add(cockpit.group);
  // The flank's guns: every battery is a kick, every bar-line salvo is a blow.
  environment.onBroadside = (cue) => {
    if (cue.kind === 'salvo') {
      flash(FLASH_CYAN, 0.3);
      feelRef?.shake(0.75, SHAKE);
      surge = Math.max(surge, 0.55);
    } else {
      flash(FLASH_CYAN, 0.13);
      feelRef?.shake(0.4, SHAKE);
      surge = Math.max(surge, 0.25);
    }
  };
  return environment.root;
}

function flash(color: Vector3, amount: number) {
  if (amount < flashUniform.value * 0.8) return;
  flashColorUniform.value.copy(color);
  flashUniform.value = Math.max(flashUniform.value, amount);
}

function driftFor(kind: string, factor = 0.86) {
  return PACED_KINDS.has(kind) ? cameraVelocity.clone().multiplyScalar(factor) : new Vector3();
}

// ---- factories ---------------------------------------------------------------------------

export function createEnemyMesh(kind: string, letter?: string) {
  const mesh = buildEnemyMesh(kind, letter);
  mesh.userData.kind = kind;
  mesh.userData.baseScale = mesh.scale.x;
  mesh.scale.setScalar(0.001);
  enemyRecords.enqueue(mesh);
  return mesh;
}

function buildEnemyMesh(kind: string, letter?: string): Group {
  switch (kind) {
    case 'letter':
      return createLetterMesh(letter ?? 'L', LETTER_COLORS);
    case 'weaver':
      return createWeaverMesh(ENEMY_COLORS);
    case 'gunship':
      return createGunshipMesh(ENEMY_COLORS);
    case 'turret':
      return createTurretMesh(ENEMY_COLORS);
    case 'generator':
      return createGeneratorMesh(ENEMY_COLORS);
    case 'core':
      return createCoreMesh(ENEMY_COLORS);
    case 'bolt':
      return createBoltMesh(ENEMY_COLORS);
    case 'dart':
    default:
      return createDartMesh(ENEMY_COLORS);
  }
}

export function setEnemyLocked(mesh: Object3D, locked: boolean) {
  mesh.userData.locked = locked;
  if (mesh.userData.isLetter) setLetterState(mesh as Group, locked ? 'locked' : 'idle');
}

export function setEnemyDenied(mesh: Object3D) {
  mesh.userData.deniedUntil = elapsedNow + 0.5;
  spawnRing(mesh.position, hdr(DENY, 1.6), 2.4, 0.3);
}

// The player's shot: a cyan-white slug. Nothing else in the level moving
// toward the enemy is this colour.
const SHOT_CORE = new OctahedronGeometry(0.3, 0).scale(0.5, 0.5, 2.6);
const SHOT_SHELL = new OctahedronGeometry(0.5, 0).scale(0.55, 0.55, 2.2);

export function createProjectileMesh() {
  const group = new Group();
  group.add(new Mesh(SHOT_CORE, new MeshBasicMaterial({ color: hdr(ICE, 2.6) })));
  group.add(new Mesh(SHOT_SHELL, createAdditiveBasicMaterial({ color: hdr(CYAN, 1.1), opacity: 0.55 })));
  projectileRecords.enqueue({ mesh: group });
  return group;
}

// ---- reticle: a gunsight with a six-cell battery around it -------------------------------

type ReticlePart = { material: MeshBasicMaterial; base: Color };

export function createReticle() {
  const group = new Group();
  const parts: ReticlePart[] = [];
  const add = (mesh: Mesh, base: Color) => {
    const material = configureAdditiveMaterial(mesh.material as MeshBasicMaterial, { color: base, side: DoubleSide });
    parts.push({ material, base });
    return mesh;
  };

  const ring = add(new Mesh(new RingGeometry(0.6, 0.64, 48), new MeshBasicMaterial()), hdr(CYAN, 1.2));
  const dot = add(new Mesh(new CircleGeometry(0.05, 14), new MeshBasicMaterial()), hdr(ICE, 2.2));
  // Four gunsight ticks, canted like a fighter's pipper.
  const ticks = new Group();
  for (let i = 0; i < 4; i += 1) {
    const tick = add(new Mesh(new PlaneGeometry(0.26, 0.045), new MeshBasicMaterial()), hdr(ICE, 1.3));
    const angle = (i / 4) * Math.PI * 2 + Math.PI / 4;
    tick.position.set(Math.cos(angle) * 0.92, Math.sin(angle) * 0.92, 0);
    tick.rotation.z = angle;
    ticks.add(tick);
  }
  // The battery: six arc cells that fill as locks are taken.
  const cells: MeshBasicMaterial[] = [];
  const battery = new Group();
  for (let i = 0; i < MAX_LOCKS; i += 1) {
    const start = Math.PI / 2 - (i + 1) * (Math.PI / 3) + 0.07;
    const cell = new Mesh(new RingGeometry(0.72, 0.8, 10, 1, start, Math.PI / 3 - 0.14), new MeshBasicMaterial());
    const material = configureAdditiveMaterial(cell.material as MeshBasicMaterial, { color: 0x000000, side: DoubleSide });
    cells.push(material);
    battery.add(cell);
  }
  group.add(ring, dot, ticks, battery);
  group.userData.parts = parts;
  group.userData.cells = cells;
  group.userData.ticks = ticks;
  group.userData.active = false;
  group.userData.lockCount = 0;
  group.userData.raildIgnoreOcclusion = true;
  reticleRef = group;
  return group;
}

export function setReticleActive(reticle: Object3D, active: boolean, lockCount: number) {
  reticle.userData.active = active;
  reticle.userData.lockCount = lockCount;
  // The pull-out is a film shot: no gunsight until the run hands control back.
  reticle.visible = !(cinema !== null && runningNow);
  const full = lockCount >= MAX_LOCKS;
  reticle.scale.setScalar(1 + lockCount * 0.045 + (active ? 0.06 : 0) + reticleKick * 0.25);
  const parts = reticle.userData.parts as ReticlePart[];
  const charge = lockCount === 0 ? null : colorForLockCount(lockCount, LOCK_GRADIENT);
  for (const part of parts) {
    if (charge) part.material.color.copy(charge).multiplyScalar(active ? 1.8 : 1.4);
    else part.material.color.copy(part.base).multiplyScalar(active ? 1.35 : 1);
  }
  const cells = reticle.userData.cells as MeshBasicMaterial[];
  cells.forEach((cell, index) => {
    if (index < lockCount) cell.color.copy(colorForLockCount(index + 1, LOCK_GRADIENT)).multiplyScalar(full ? 2.4 + beatEnergy : 1.7);
    else cell.color.copy(CYAN).multiplyScalar(active ? 0.16 : 0.07);
  });
}

// Lock brackets share their geometry; only the materials are per-lock.
const LOCK_BRACKETS = [0, 1, 2, 3].map((index) => {
  const angle = (index / 4) * Math.PI * 2 + Math.PI / 4;
  return new RingGeometry(0.9, 1.0, 4, 1, angle - 0.36, 0.72);
});
const LOCK_CIRCLE = new RingGeometry(0.7, 0.725, 32);

function makeLockRing(color: Color): Group {
  const group = new Group();
  // Four corner brackets and a thin ring: a targeting box closing on the hostile.
  const material = createAdditiveBasicMaterial({ color: hdr(color, 1.9), side: DoubleSide });
  for (const bracket of LOCK_BRACKETS) group.add(new Mesh(bracket, material));
  group.add(new Mesh(LOCK_CIRCLE, createAdditiveBasicMaterial({ color: hdr(color.clone().lerp(ICE, 0.5), 1.3), side: DoubleSide })));
  group.userData.raildIgnoreOcclusion = true;
  return group;
}

// ---- event choreography ------------------------------------------------------------------

export function installVisualEventHandlers(bus: EventBus, scene: Scene, cameraFeel: CameraFeelRig) {
  feelRef = cameraFeel;

  bus.on('spawn', ({ enemyId, kind, worldPosition }) => {
    const record = enemyRecords.claim(enemyId, kind);
    if (!record) return;
    if (kind === 'bolt') {
      // Muzzle report where the bolt left its gun.
      spawnGlint(worldPosition, hdr(CRIMSON, 2.2), 2.2, 0.16, driftFor('bolt'));
      spawnRing(worldPosition, hdr(CRIMSON, 1.5), 2.6, 0.26, driftFor('bolt'));
    } else if (kind === 'generator') {
      spawnRing(worldPosition, hdr(ENEMY_COLORS.shield, 1.6), 9, 0.7);
    } else if (kind === 'core') {
      spawnRing(worldPosition, hdr(GOLD, 1.5), 8, 0.6);
      spawnGlint(worldPosition, hdr(WHITE_HOT, 2), 4, 0.3);
    } else if (kind === 'turret') {
      spawnRing(worldPosition, hdr(MOLTEN, 1.2), 3.4, 0.4);
    } else if (kind !== 'letter') {
      spawnGlint(worldPosition, hdr(MOLTEN, 1.3), 1.2, 0.2, driftFor(kind));
    }
  });

  bus.on('lock', ({ enemyId, worldPosition, lockCount }) => {
    const lockColor = colorForLockCount(lockCount, LOCK_GRADIENT);
    const record = enemyRecords.get(enemyId);
    if (record && !record.lockRing) lockRings.attach(record, makeLockRing(lockColor), scene);
    else if (record?.lockRing) record.lockRing.userData.bump = 1;
    spawnRing(worldPosition, hdr(lockColor, 1.5), 2.4, 0.24, record ? driftFor(record.kind) : undefined);
    reticleKick = Math.max(reticleKick, lockCount >= MAX_LOCKS ? 1 : 0.45);
    if (lockCount >= MAX_LOCKS) {
      // A full battery: the sight flares and the frame takes a breath.
      flash(FLASH_GOLD, 0.07);
      cameraFeel.kickFov(-1.6, { decay: 7 });
    }
  });

  bus.on('unlock', ({ enemyId }) => {
    const record = enemyRecords.get(enemyId);
    if (record) lockRings.detach(record);
  });

  bus.on('fire', ({ projectileId, worldPosition, volleySize, indexInVolley }) => {
    projectileRecords.claim(projectileId);
    spawnGlint(worldPosition, hdr(ICE, 1.4), 0.6, 0.12, cameraVelocity);
    // The shot leaves from the wing cannons: a tracer from below the canopy to the sight.
    const camera = cameraRef;
    if (camera && cockpit) {
      const side = (indexInVolley ?? 0) % 2 === 0 ? -1 : 1;
      const muzzle = camera.localToWorld(new Vector3(...cockpit.muzzle(side)));
      spawnBeam(muzzle, worldPosition, hdr(CYAN, 1.6), 0.07, 0.1, { drift: cameraVelocity });
      cockpit.fire(side);
    }
    cameraFeel.kickFov(volleySize >= MAX_LOCKS ? 0.5 : 0.22, { decay: 9 });
    if (indexInVolley === 0 && volleySize >= 4) cameraFeel.shake(0.16 + volleySize * 0.03, SHAKE);
  });

  bus.on('hit', ({ enemyId, projectileId, worldPosition, lethal }) => {
    projectileRecords.delete(projectileId);
    const record = enemyRecords.get(enemyId);
    const drift = record ? driftFor(record.kind) : undefined;
    burstSparks(worldPosition, hdr(ICE, 1.1), 5, 12, { drift, life: 0.3 });
    if (record && !lethal) {
      record.mesh.userData.damageFlashUntil = elapsedNow + 0.3;
      spawnGlint(worldPosition, hdr(ICE, 2), 1.6, 0.16, drift);
      burstSparks(worldPosition, hdr(MOLTEN, 1.4), 6, 16, { drift, life: 0.5, coolTo: OBSIDIAN });
      if (record.kind === 'generator') environment?.setShield(GENERATOR_COUNT - generatorsKilled, GENERATOR_COUNT);
    }
  });

  bus.on('stage', ({ enemyId, worldPosition }) => {
    const record = enemyRecords.get(enemyId);
    if (!record) return;
    // A core layer comes off: the film bursts, or the armour petals blow clear.
    cameraFeel.shake(0.5, SHAKE);
    spawnRing(worldPosition, hdr(GOLD, 1.6), 9, 0.5);
    spawnFireball(worldPosition, hdr(MOLTEN, 1.8), 6, 0.4);
    burstSparks(worldPosition, hdr(MOLTEN, 1.6), 18, 22, { life: 0.9, size: 1.8, coolTo: OBSIDIAN });
    flash(FLASH_GOLD, 0.1);
  });

  bus.on('kill', ({ enemyId, worldPosition }) => {
    const record = enemyRecords.get(enemyId);
    if (!record) return;
    const kind = record.kind;
    const drift = driftFor(kind);
    const accent = (record.mesh.userData.accent as Color | undefined) ?? MOLTEN;
    if (kind === 'letter') {
      burstSparks(worldPosition, hdr(CYAN, 1.3), 10, 9, { life: 0.5 });
      spawnRing(worldPosition, hdr(CYAN, 1.2), 3, 0.35);
    } else if (kind === 'bolt') {
      spawnGlint(worldPosition, hdr(CRIMSON, 2), 2, 0.16, drift);
      burstSparks(worldPosition, hdr(CRIMSON, 1.4), 6, 10, { drift, life: 0.3 });
    } else if (kind === 'generator') {
      generatorsKilled += 1;
      environment?.setShield(GENERATOR_COUNT - generatorsKilled, GENERATOR_COUNT);
      cameraFeel.shake(0.85, SHAKE);
      flash(FLASH_GOLD, 0.22);
      spawnFireball(worldPosition, hdr(WHITE_HOT, 2), 13, 0.55);
      spawnFireball(worldPosition, hdr(ENEMY_COLORS.shield, 1.6), 22, 0.8);
      spawnRing(worldPosition, hdr(GOLD, 1.6), 20, 0.7);
      spawnRing(worldPosition, hdr(ENEMY_COLORS.shield, 1.4), 34, 1.0);
      burstSparks(worldPosition, hdr(MOLTEN, 1.7), 30, 30, { life: 1.1, size: 2, coolTo: OBSIDIAN });
      // The feed beam collapses up into the film.
      spawnBeam(worldPosition, worldPosition.clone().add(new Vector3(0, 72, 0)), hdr(ENEMY_COLORS.shield, 2.2), 1.4, 0.45);
    } else if (kind === 'core') {
      cameraFeel.shake(1.0, SHAKE);
      flash(FLASH_GOLD, 0.3);
      spawnFireball(worldPosition, hdr(WHITE_HOT, 2.4), 16, 0.7);
      spawnRing(worldPosition, hdr(GOLD, 1.8), 26, 0.8);
      burstSparks(worldPosition, hdr(GOLD, 1.8), 36, 32, { life: 1.2, size: 2.2, coolTo: OBSIDIAN });
    } else {
      // Swarm craft and turrets: a hard molten pop, shrapnel cooling to black.
      const heavy = kind === 'gunship';
      spawnFireball(worldPosition, hdr(heavy ? WHITE_HOT : GOLD, 1.9), heavy ? 7 : 4.2, heavy ? 0.42 : 0.3, drift);
      spawnRing(worldPosition, hdr(accent, 0.8), heavy ? 9 : 5.4, heavy ? 0.5 : 0.36, drift);
      spawnGlint(worldPosition, hdr(ICE, 1.8), heavy ? 2.4 : 1.5, 0.16, drift);
      burstSparks(worldPosition, hdr(MOLTEN, 1.5), heavy ? 22 : 11, heavy ? 20 : 15, { drift, life: 0.75, size: heavy ? 1.7 : 1.25, coolTo: OBSIDIAN });
      if (heavy) cameraFeel.shake(0.4, SHAKE);
    }
    enemyRecords.delete(enemyId, { dispose: true });
  });

  bus.on('miss', ({ enemyId, worldPosition }) => {
    const record = enemyRecords.get(enemyId);
    if (!record) return;
    if (cinema !== null && record.kind !== 'letter') {
      // The flagship is settled: whatever was still flying dies with the moment.
      spawnGlint(worldPosition, hdr(MOLTEN, 1.6), 1.6, 0.2);
    } else if (record.kind === 'generator' || record.kind === 'turret') {
      // An emplacement survived the pass: a sour molten flare as it slides by.
      spawnRing(worldPosition, hdr(MOLTEN, 0.9), 4, 0.4);
    } else if (record.kind !== 'letter') {
      burstSparks(worldPosition, hdr(MOLTEN, 0.5), 3, 4, { life: 0.3 });
    }
    enemyRecords.delete(enemyId, { dispose: true });
  });

  bus.on('reject', () => {
    reticleKick = 1;
    flash(FLASH_CRIMSON, 0.06);
    if (reticleRef) spawnRing(reticleRef.position, hdr(DENY, 1.5), 1.8, 0.24, cameraVelocity);
  });

  bus.on('volley', ({ size, kills }) => {
    if (size >= 5 && kills === size) {
      beatEnergy = Math.max(beatEnergy, 1.5);
      flash(FLASH_CYAN, 0.16);
      surge = Math.max(surge, 0.3);
    }
  });

  bus.on('beat', ({ isDownbeat }) => {
    beatEnergy = Math.max(beatEnergy, isDownbeat ? 1 : 0.45);
  });

  bus.on('playerhit', () => {
    hullAlarm = 1;
    flash(FLASH_CRIMSON, 0.3);
    cameraFeel.shake(1.3, SHAKE);
  });

  bus.on('bossphase', ({ phase }) => {
    if (phase === 'exposed') {
      // The last generator is gone and the film comes down around the hull.
      environment?.setShield(0, GENERATOR_COUNT);
      flash(FLASH_GOLD, 0.4);
      cameraFeel.shake(1.1, SHAKE);
      surge = Math.max(surge, 0.6);
    } else if (phase === 'destroyed') {
      beginCinema(true);
    }
  });

  bus.on('runstart', () => {
    resetEffects();
    enemyRecords.clear({ dispose: true, pending: true });
    projectileRecords.clear({ pending: true });
    environment?.reset();
    generatorsKilled = 0;
    cinema = null;
    lastRunTime = -1;
    surge = 0;
    fovOffset = 0;
    hullAlarm = 0;
    hasLastCameraPosition = false;
    flashUniform.value = 0;
    damageUniform.value = 0;
    letterboxUniform.value = 0;
    cameraFeel.restore();
  });

  bus.on('runend', () => {
    lastRunTime = -1;
    fovOffset = 0;
    surge = 0;
    cameraFeel.restore();
  });
}

function beginCinema(won: boolean) {
  if (cinema !== null) return;
  cinema = { startedAt: Math.max(0, lastRunTime), won };
  flash(won ? FLASH_WHITE : FLASH_CRIMSON, won ? 1.25 : 0.5);
  feelRef?.shake(won ? 2 : 0.8, SHAKE);
  if (won) environment?.breakFlagship();
  else environment?.sealFlagship();
}

/** True once the pull-out owns the camera; index.ts uses it to stop narrating the fight. */
export function cinemaActive() {
  return cinema !== null;
}

// ---- per-frame update --------------------------------------------------------------------

let cameraRef: PerspectiveCamera | null = null;

export function updateVisuals(dt: number, ctx: VisualContext) {
  elapsedNow = ctx.elapsed;
  runningNow = ctx.running;
  cameraRef = ctx.camera;
  beatEnergy = Math.max(0, beatEnergy - dt * 4.4);
  surge = Math.max(0, surge - dt * 1.1);
  reticleKick = Math.max(0, reticleKick - dt * 6);
  hullAlarm = Math.max(0, hullAlarm - dt * 0.9);

  if (hasLastCameraPosition && dt > 0) {
    cameraVelocity.copy(ctx.camera.position).sub(lastCameraPosition).multiplyScalar(1 / dt);
    if (cameraVelocity.length() > 160) cameraVelocity.setLength(160);
  } else {
    cameraVelocity.set(0, 0, 0);
  }
  lastCameraPosition.copy(ctx.camera.position);
  hasLastCameraPosition = true;

  const runTime = ctx.running ? ctx.runTime : 0;
  updateRunCues(ctx);

  environment?.update({
    camera: ctx.camera,
    dt,
    elapsed: ctx.elapsed,
    runTime,
    running: ctx.running,
    speed: ctx.running ? (cinema ? 30 : flightSpeedAt(runTime)) : 0,
    beat: beatEnergy,
  });

  for (const [enemyId, record] of enemyRecords.entries()) {
    if (!record.mesh.parent) {
      enemyRecords.delete(enemyId, { dispose: true });
      continue;
    }
    updateEnemyRecord(record, dt, ctx);
  }

  for (const [projectileId, record] of projectileRecords.entries()) {
    if (!record.mesh.parent) {
      projectileRecords.delete(projectileId);
      continue;
    }
    dropTrail(record.mesh.position, hdr(CYAN, 0.9), cameraVelocity.clone().multiplyScalar(0.5), 0.22, 0.55);
  }

  if (cockpit) {
    // Rigid to the canopy; out of shot for the pull-out and the summary over it.
    cockpit.group.position.copy(ctx.camera.position);
    cockpit.group.quaternion.copy(ctx.camera.quaternion);
    cockpit.group.visible = cinema === null;
    cockpit.update(dt);
  }

  if (reticleRef) {
    const active = reticleRef.userData.active === true;
    const ticks = reticleRef.userData.ticks as Group;
    ticks.rotation.z += dt * (active ? 2.6 : 0.5);
  }

  flashUniform.value = Math.max(0, flashUniform.value - dt * (flashUniform.value > 0.7 ? 1.5 : 2.6));
  damageUniform.value += ((hullAlarm > 0.02 ? 0.25 + hullAlarm * 0.75 : 0) - damageUniform.value) * Math.min(1, dt * 8);
  const bars = cinema !== null && ctx.running ? 1 : 0;
  letterboxUniform.value += (bars - letterboxUniform.value) * Math.min(1, dt * (bars ? 5 : 1.6));

  updateEffects(dt, ctx.camera);
}

// Moments that belong to the clock rather than to an event.
function updateRunCues(ctx: VisualContext) {
  if (!ctx.running) {
    lastRunTime = -1;
    return;
  }
  const crossed = (time: number) => lastRunTime >= 0 && lastRunTime < time && ctx.runTime >= time;
  if (crossed(CATAPULT_TIME)) {
    // The catapult lets go on the bar-1 downbeat.
    flash(FLASH_CYAN, 0.4);
    ctx.feel.shake(1.1, SHAKE);
    ctx.feel.kickFov(11, { decay: 1.6 });
    surge = 1;
  }
  if (crossed(FLANK_TIME)) {
    ctx.feel.kickFov(6, { decay: 2.2 });
    surge = Math.max(surge, 0.8);
  }
  if (crossed(TRENCH_TIME + 0.4)) {
    ctx.feel.kickFov(7, { decay: 2 });
    ctx.feel.shake(0.5, SHAKE);
    surge = Math.max(surge, 0.7);
  }
  // The deadline: cores still standing seal, and the pull-out shows the line holding.
  if (ctx.runTime >= FINALE_TIME && cinema === null) beginCinema(false);
  lastRunTime = ctx.runTime;
}

function updateEnemyRecord(record: EnemyRecord, dt: number, ctx: VisualContext) {
  const mesh = record.mesh;
  const userData = mesh.userData;
  if (record.bornAt === null) record.bornAt = elapsedNow;
  const age = elapsedNow - record.bornAt;
  const base = (userData.baseScale as number | undefined) ?? 1;
  // A bolt braking in front of the canopy shrinks as it closes, so the last
  // instant before impact is a hot point rather than a wall of flare.
  const closeUp = userData.isHostileShot ? MathUtils.clamp(mesh.position.distanceTo(ctx.camera.position) / 7, 0.2, 1) : 1;
  mesh.scale.setScalar(base * closeUp * easeOutBack(Math.min(1, age / 0.34)));

  updateEnemyTint(record);

  const spinParts = userData.spinParts as Object3D[] | undefined;
  if (spinParts) for (const part of spinParts) part.rotation.y += dt * (part.userData.spinSpeed as number);

  const billboards = userData.billboards as Object3D[] | undefined;
  if (billboards) {
    for (const billboard of billboards) {
      // Counter the parent's rotation so the halo keeps facing the canopy.
      billboard.quaternion.copy(mesh.quaternion).invert().multiply(ctx.camera.quaternion);
    }
  }

  const chargeHalo = userData.chargeHalo as Mesh | undefined;
  if (chargeHalo) {
    const charge = (userData.charge as number | undefined) ?? 0;
    chargeHalo.visible = charge > 0.02;
    chargeHalo.scale.setScalar(0.3 + charge * 1.5 + Math.sin(elapsedNow * 40) * 0.08 * charge);
  }

  const engines = userData.engines as Mesh[] | undefined;
  if (engines) {
    const thrust = (userData.thrust as number | undefined) ?? 0.6;
    for (const engine of engines) {
      engine.visible = thrust > 0.02;
      const size = (record.kind === 'dart' ? 0.9 : 0.8) * (0.55 + thrust * 0.6);
      engine.scale.setScalar(size * (1 + Math.sin(elapsedNow * 31 + mesh.id) * 0.08));
    }
  }

  if (record.kind === 'core') {
    const stage = (userData.stage as number | undefined) ?? 0;
    const count = (userData.stageCount as number | undefined) ?? 2;
    (userData.setStage as (remaining: number) => void)(count - stage);
  }

  if (userData.isHostileShot) {
    dropTrail(mesh.position, userData.trailColor as Color, cameraVelocity.clone().multiplyScalar(0.8), 0.3, 0.8);
    const pulse = userData.pulse as Mesh;
    pulse.scale.setScalar(1.4 + Math.sin(elapsedNow * 22) * 0.35);
  }

  if (record.lockRing) {
    const ring = record.lockRing;
    mesh.getWorldPosition(ring.position);
    ring.quaternion.copy(ctx.camera.quaternion);
    ring.rotateZ(elapsedNow * 1.8);
    const bump = ((ring.userData.bump as number | undefined) ?? 1) * Math.exp(-dt * 9);
    ring.userData.bump = bump;
    const fit = (userData.lockRingScale as number | undefined) ?? 1;
    ring.scale.setScalar(2.0 * fit * (1 + bump * 0.5 + Math.sin(elapsedNow * 9) * 0.04));
  }
}

function updateEnemyTint(record: EnemyRecord) {
  const userData = record.mesh.userData;
  const denied = ((userData.deniedUntil as number | undefined) ?? -Infinity) > elapsedNow;

  if (userData.isLetter) {
    if (denied) setLetterState(record.mesh, 'denied');
    else setLetterState(record.mesh, userData.locked === true ? 'locked' : 'idle');
    return;
  }

  const parts = userData.parts as TintPart[] | undefined;
  if (!parts) return;
  const locked = userData.locked === true;
  const damageFlash = ((userData.damageFlashUntil as number | undefined) ?? -Infinity) > elapsedNow;
  // Sleepers drift dark until something wakes them: edges banked low, eyes off.
  const cold = userData.cold === true && !locked;
  const blink = cold ? 0.22 + Math.max(0, Math.sin(elapsedNow * 3.1 + record.mesh.id)) * 0.3 : 1;

  for (const part of parts) {
    if (denied) {
      part.material.color.copy(part.kind === 'fill' ? DENIED_FILL : DENIED_EDGE);
    } else if (damageFlash) {
      part.material.color.copy(WHITE_HOT).multiplyScalar(part.kind === 'fill' ? 0.6 : 2.2);
    } else if (locked) {
      part.material.color.copy(part.kind === 'fill' ? LOCKED_FILL : part.kind === 'edge' ? LOCKED_EDGE : LOCKED_CORE);
    } else {
      part.material.color.copy(part.base).multiplyScalar(part.kind === 'fill' ? 1 : blink);
    }
  }
}

// ---- camera ------------------------------------------------------------------------------

/** Runs inside the runner's camera hook: bank, corkscrew roll, FOV, shake — and the final pull-out. */
export function updateCameraEffects(ctx: CameraEffectsContext) {
  const { camera, runTime, dt, feel } = ctx;

  if (cinema !== null && runTime >= cinema.startedAt + CUT_DELAY) {
    applyCinemaCamera(camera, runTime, cinema);
    fovOffset = MathUtils.lerp(fovOffset, 0, Math.min(1, dt * 3));
    feel.setFovOffset(fovOffset);
    feel.update(dt, { shake: SHAKE });
    return;
  }

  // Bank into the script's turns and wind through its corkscrews.
  camera.rotateZ(flightRollAt(runTime));

  const speed = flightSpeedAt(runTime);
  const sectionBoost = runTime >= FLANK_TIME && runTime < bar(14.8) ? 6 : runTime >= TRENCH_TIME && runTime < bar(33) ? 7 : 0;
  const target = (speed - 24) * 0.17 + sectionBoost + flightCorkscrewAmount(runTime) * 5 + beatEnergy * 0.7 + surge * 6;
  fovOffset = MathUtils.lerp(fovOffset, target, Math.min(1, dt * 5));
  feel.setFovOffset(fovOffset);
  feel.update(dt, { shake: SHAKE });
}

// The pull-out. A flash covers the cut from the trench to a camera low over
// the dreadnought's back; from there it dollies out and up to the rail's own
// last pose, so the frame it ends on is the frame the run summary sits over.
function applyCinemaCamera(camera: PerspectiveCamera, runTime: number, shot: Cinema) {
  const cutAt = shot.startedAt + CUT_DELAY;
  const s = MathUtils.clamp((runTime - cutAt) / Math.max(0.5, BROADSIDE_DURATION - cutAt), 0, 1);
  const travel = 1 - (1 - s) ** 2.4;
  cinemaPosition.copy(PULLOUT.start).lerp(PULLOUT.rest, travel);
  // A slight lateral arc so the fleets slide through the frame instead of just shrinking.
  cinemaPosition.x += Math.sin(travel * Math.PI) * -46;

  cinemaTarget.copy(environment?.dreadnoughtCenter ?? PULLOUT.start);
  cinemaMatrix.lookAt(cinemaPosition, cinemaTarget, WORLD_UP);
  cinemaLook.setFromRotationMatrix(cinemaMatrix);
  cinemaTarget.copy(cinemaPosition).add(PULLOUT.direction);
  cinemaMatrix.lookAt(cinemaPosition, cinemaTarget, WORLD_UP);
  cinemaRest.setFromRotationMatrix(cinemaMatrix);

  camera.position.copy(cinemaPosition);
  camera.quaternion.copy(cinemaLook).slerp(cinemaRest, MathUtils.smoothstep(s, 0.3, 1));
  camera.updateMatrixWorld();
}

function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
}
