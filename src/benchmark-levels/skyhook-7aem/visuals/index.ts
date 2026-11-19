import {
  BoxGeometry,
  CircleGeometry,
  Color,
  DoubleSide,
  EdgesGeometry,
  Group,
  LineBasicMaterial,
  LineSegments,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  OctahedronGeometry,
  PlaneGeometry,
  RingGeometry,
  Scene,
  Vector3,
} from 'three';
import type { Camera, PerspectiveCamera } from 'three';
import type { CameraFeelRig, CameraFeelShakeOptions } from '../../../engine/camera-feel';
import { colorForLockCount } from '../../../engine/locks';
import {
  createAdornmentSlot,
  createPendingVisualRecords,
} from '../../../engine/visual-kit';
import type { EventBus } from '../../../events';
import {
  CLOUD_BREAK_TIME,
  speedFactorAt,
  type SkyhookTelemetry,
} from '../gameplay';
import { animateDerrickCoreMesh, createClampPodMesh, createDerrickCoreMesh } from './derrick-mesh';
import { SkyhookEffects } from './effects';
import {
  createBoltMesh,
  createKiteMesh,
  createLeechMesh,
  createSentinelMesh,
  createSiphonMesh,
  createSquallMesh,
  createVaneMesh,
  type TintPart,
} from './enemies';
import { createEnvironmentInternal, type SkyhookEnvironment } from './environment';
import { createLetterMesh, setLetterDenied, setLetterLocked } from './letters';
import {
  AMBER_WARNING,
  CARBON_DARK,
  CERAMIC_WHITE,
  HAZARD_ORANGE,
  hdr,
  LOCK_GRADIENT,
  SIGNAL_RED,
  TUNGSTEN_WHITE,
} from './palette';
import { cloudMistUniform, damageUniform, flashUniform } from './post-fx';

export type VisualUpdateContext = {
  scene: Scene;
  camera: Camera;
  elapsed: number;
  runTime: number;
  runProgress: number;
  running: boolean;
  feel: CameraFeelRig;
  telemetry: SkyhookTelemetry;
};

export type CameraEffectsContext = {
  camera: PerspectiveCamera;
  runTime: number;
  running: boolean;
  feel: CameraFeelRig;
};

type EnemyRecord = {
  mesh: Group;
  kind: string;
  bornAt: number | null;
  lockBracket: Group | null;
};

type ProjectileRecord = {
  mesh: Object3D;
};

const SKYHOOK_SHAKE: CameraFeelShakeOptions = {
  decay: 2.8,
  maxTrauma: 1.6,
  pitchDegrees: 0.34,
  yawDegrees: 0.26,
  rollDegrees: 0.65,
  frequency: 9.2,
  smoothing: 22,
};

// Shared projectile & lock-bracket geometries (zero per-spawn allocation).
const projCoreGeo = new OctahedronGeometry(0.24, 0);
projCoreGeo.scale(0.55, 0.55, 2.5);
const projRingGeo = new RingGeometry(0.32, 0.44, 12);
const bracketBoxGeo = new BoxGeometry(2.5, 2.5, 0.04);
const bracketEdgesGeo = new EdgesGeometry(bracketBoxGeo);

let environment: SkyhookEnvironment | null = null;
let effects: SkyhookEffects | null = null;
let elapsedNow = 0;
let beatPulse = 0;
let trailAccumulator = 0;
let derrickEnemyId = -1;
const _bowWorld = new Vector3();

const lockBrackets = createAdornmentSlot<EnemyRecord, Group>({
  get: (record) => record.lockBracket,
  set: (record, bracket) => {
    record.lockBracket = bracket;
  },
});

const enemyRecords = createPendingVisualRecords<Group, EnemyRecord>({
  createRecord: (mesh) => ({
    mesh,
    kind: String(mesh.userData.kind ?? 'kite'),
    bornAt: null,
    lockBracket: null,
  }),
  disposeRecord: (record) => lockBrackets.detach(record),
});

const projectileRecords = createPendingVisualRecords<ProjectileRecord, ProjectileRecord>({
  createRecord: (record) => record,
});

function createLockBracketMesh(scale = 1.0): Group {
  const group = new Group();
  group.userData.raildIgnoreOcclusion = true;
  const mat = new LineBasicMaterial({ color: hdr(HAZARD_ORANGE, 1.6) });
  const lines = new LineSegments(bracketEdgesGeo, mat);
  lines.scale.setScalar(scale);
  group.add(lines);
  return group;
}

export function createEnvironment(scene: Scene) {
  environment = createEnvironmentInternal(scene);
  effects = new SkyhookEffects(scene);
  return environment.root;
}

export function disposeVisuals(scene: Scene) {
  enemyRecords.clear({ dispose: true, pending: true });
  projectileRecords.clear({ pending: true });
  effects?.dispose(scene);
  effects = null;
  environment?.dispose(scene);
  environment = null;
  cloudMistUniform.value = 0;
  flashUniform.value = 0;
  damageUniform.value = 0;
}

export function createEnemyMesh(kind: string, letter?: string) {
  const mesh = buildEnemyMesh(kind, letter);
  mesh.userData.kind = kind;
  mesh.scale.setScalar(0.001);
  enemyRecords.enqueue(mesh);
  return mesh;
}

function buildEnemyMesh(kind: string, letter?: string): Group {
  switch (kind) {
    case 'letter':
      return createLetterMesh(letter ?? 'I');
    case 'kite':
      return createKiteMesh();
    case 'siphon':
      return createSiphonMesh();
    case 'squall':
      return createSquallMesh();
    case 'vane':
      return createVaneMesh();
    case 'leech':
      return createLeechMesh();
    case 'sentinel':
      return createSentinelMesh();
    case 'bolt':
      return createBoltMesh();
    case 'clamp':
      return createClampPodMesh();
    case 'derrick':
      return createDerrickCoreMesh();
    default:
      return createKiteMesh();
  }
}

export function setEnemyLocked(mesh: Object3D, locked: boolean) {
  mesh.userData.locked = locked;
  if (mesh.userData.isLetter) {
    setLetterLocked(mesh as Group, locked);
  }
}

export function setEnemyDenied(mesh: Object3D) {
  mesh.userData.deniedUntil = elapsedNow + 0.48;
  if (mesh.userData.isLetter) setLetterDenied(mesh as Group, true);
  effects?.spawnRing(mesh.position, hdr(SIGNAL_RED, 1.55), 2.8, 0.32);
}

// Player homing ordnance: utilitarian tungsten-core tracer with hazard-orange collar.
export function createProjectileMesh() {
  const group = new Group();
  const core = new Mesh(projCoreGeo, new MeshBasicMaterial({ color: hdr(TUNGSTEN_WHITE, 1.8) }));
  const collar = new Mesh(
    projRingGeo,
    new MeshBasicMaterial({ color: hdr(HAZARD_ORANGE, 1.65), side: DoubleSide }),
  );
  collar.position.z = -0.35;
  group.add(core, collar);
  projectileRecords.enqueue({ mesh: group });
  return group;
}

// Utilitarian aerospace optical sight: dark-backed white ceramic ticks + hazard-orange lock charge.
// Crisp & readable against blinding sunlit clouds AND black orbital space, even at bloom = 0.
export function createReticle() {
  const group = new Group();
  const parts: Array<{ material: MeshBasicMaterial; base: Color }> = [];

  const addPart = (mesh: Mesh, base: Color) => {
    const material = mesh.material as MeshBasicMaterial;
    material.color.copy(base);
    material.side = DoubleSide;
    parts.push({ material, base });
  };

  // Dark contrast halo ring behind the reticle so it pops even against white clouds!
  const backRing = new Mesh(
    new RingGeometry(0.57, 0.69, 32),
    new MeshBasicMaterial({ color: CARBON_DARK, side: DoubleSide, transparent: true, opacity: 0.65 }),
  );
  backRing.position.z = -0.01;
  group.add(backRing);

  const outerRing = new Mesh(new RingGeometry(0.60, 0.65, 32), new MeshBasicMaterial());
  addPart(outerRing, CERAMIC_WHITE.clone());

  // Four crisp crosshair corner brackets
  const brackets = new Group();
  for (let i = 0; i < 4; i += 1) {
    const tick = new Mesh(new PlaneGeometry(0.28, 0.06), new MeshBasicMaterial());
    addPart(tick, HAZARD_ORANGE.clone());
    const angle = (i * Math.PI) / 2;
    tick.position.set(Math.cos(angle) * 0.86, Math.sin(angle) * 0.86, 0);
    tick.rotation.z = angle;
    brackets.add(tick);
  }

  // Inner rotating rangefinder ring
  const spinner = new Group();
  const innerRing = new Mesh(new RingGeometry(0.32, 0.36, 4), new MeshBasicMaterial());
  addPart(innerRing, CERAMIC_WHITE.clone());
  spinner.add(innerRing);

  const centerDot = new Mesh(new CircleGeometry(0.055, 12), new MeshBasicMaterial());
  addPart(centerDot, hdr(TUNGSTEN_WHITE, 1.55));

  group.add(outerRing, brackets, spinner, centerDot);
  group.userData.parts = parts;
  group.userData.spinner = spinner;
  group.userData.brackets = brackets;
  group.userData.active = false;
  return group;
}

export function setReticleActive(reticle: Object3D, active: boolean, lockCount: number) {
  reticle.userData.active = active;
  reticle.scale.setScalar(1 + lockCount * 0.07 + (active ? 0.05 : 0));
  const parts = reticle.userData.parts as Array<{ material: MeshBasicMaterial; base: Color }>;
  const charge = lockCount === 0 ? null : colorForLockCount(lockCount, LOCK_GRADIENT);
  for (const part of parts) {
    if (charge) {
      part.material.color.copy(hdr(charge, active ? 1.55 : 1.25));
    } else {
      part.material.color.copy(part.base).multiplyScalar(active ? 1.2 : 1.0);
    }
  }
}

export function installVisualEventHandlers(bus: EventBus, _scene: Scene, feel: CameraFeelRig) {
  const offs: Array<() => void> = [];

  offs.push(
    bus.on('runstart', () => {
      enemyRecords.clear({ dispose: true, pending: true });
      projectileRecords.clear({ pending: true });
      effects?.reset();
      derrickEnemyId = -1;
      cloudMistUniform.value = 0;
      flashUniform.value = 0;
      damageUniform.value = 0;
      feel.restore();
    }),
  );

  offs.push(
    bus.on('spawn', ({ enemyId, kind }) => {
      const record = enemyRecords.claim(enemyId);
      if (record) {
        record.kind = kind;
        record.bornAt = elapsedNow;
      }
      if (kind === 'derrick') derrickEnemyId = enemyId;
    }),
  );

  offs.push(
    bus.on('lock', ({ enemyId, worldPosition, lockCount }) => {
      const record = enemyRecords.get(enemyId);
      if (record) {
        const scale = record.kind === 'derrick' ? 2.8 : record.kind === 'clamp' ? 1.6 : 1.15;
        lockBrackets.attach(record, record.mesh, createLockBracketMesh(scale));
      }
      effects?.spawnRing(worldPosition, hdr(HAZARD_ORANGE, 1.35), 2.1 + lockCount * 0.12, 0.22);
    }),
  );

  offs.push(
    bus.on('unlock', ({ enemyId }) => {
      const record = enemyRecords.get(enemyId);
      if (record) lockBrackets.detach(record);
    }),
  );

  offs.push(
    bus.on('fire', ({ projectileId, volleySize, targetPosition, worldPosition }) => {
      projectileRecords.claim(projectileId);
      const origin = environment ? environment.getClimberBowWorld(_bowWorld) : worldPosition;
      effects?.spawnBeam(origin, targetPosition, hdr(TUNGSTEN_WHITE, 1.4), 0.12);
      if (volleySize >= 6) {
        feel.kickFov(2.2, { decay: 6.5 });
        feel.shake(0.24, SKYHOOK_SHAKE);
      } else {
        feel.shake(0.08, SKYHOOK_SHAKE);
      }
    }),
  );

  offs.push(
    bus.on('hit', ({ enemyId, projectileId, worldPosition, lethal }) => {
      projectileRecords.delete(projectileId);
      const record = enemyRecords.get(enemyId);
      if (record) record.mesh.userData.hitFlashUntil = elapsedNow + 0.12;
      if (!lethal) {
        const isBoss = enemyId === derrickEnemyId;
        effects?.burstDebris(worldPosition, isBoss ? 12 : 6, HAZARD_ORANGE, isBoss ? 16 : 10, isBoss ? 1.2 : 0.75, 10);
        effects?.spawnRing(worldPosition, hdr(AMBER_WARNING, 1.4), isBoss ? 4.2 : 2.2, 0.24);
        feel.shake(isBoss ? 0.35 : 0.14, SKYHOOK_SHAKE);
      }
    }),
  );

  offs.push(
    bus.on('stage', ({ enemyId, worldPosition }) => {
      const isBoss = enemyId === derrickEnemyId;
      effects?.burstDebris(worldPosition, isBoss ? 26 : 14, CERAMIC_WHITE, isBoss ? 22 : 14, isBoss ? 1.5 : 1.0, 12);
      effects?.spawnRing(worldPosition, hdr(HAZARD_ORANGE, 1.7), isBoss ? 9.5 : 4.2, 0.45);
      if (isBoss) {
        flashUniform.value = Math.max(flashUniform.value, 0.32);
        feel.kickFov(4.2, { decay: 4.5 });
        feel.shake(0.85, SKYHOOK_SHAKE);
      }
    }),
  );

  offs.push(
    bus.on('kill', ({ enemyId, worldPosition }) => {
      const record = enemyRecords.get(enemyId);
      enemyRecords.delete(enemyId, { dispose: true });
      const isBoss = enemyId === derrickEnemyId;
      const accent = (record?.mesh.userData.accent as Color | undefined) ?? HAZARD_ORANGE;
      if (isBoss) {
        // Colossal structural breakup of The Derrick!
        effects?.burstDebris(worldPosition, 48, CERAMIC_WHITE, 26, 1.9, 14);
        effects?.burstDebris(worldPosition, 30, HAZARD_ORANGE, 20, 1.4, 8);
        effects?.spawnRing(worldPosition, hdr(TUNGSTEN_WHITE, 1.9), 18, 0.75);
        effects?.spawnRing(worldPosition, hdr(HAZARD_ORANGE, 1.8), 13, 0.58);
        flashUniform.value = 0.58;
        feel.kickFov(6.5, { decay: 3.2 });
        feel.shake(1.35, SKYHOOK_SHAKE);
      } else {
        const count = record?.kind === 'clamp' || record?.kind === 'sentinel' ? 18 : 11;
        const ringSize = record?.kind === 'clamp' ? 5.6 : 3.4;
        effects?.burstDebris(worldPosition, count, accent, 14, 1.0, 14);
        effects?.spawnRing(worldPosition, hdr(accent, 1.45), ringSize, 0.32);
        feel.shake(record?.kind === 'clamp' ? 0.45 : 0.16, SKYHOOK_SHAKE);
      }
    }),
  );

  offs.push(
    bus.on('miss', ({ enemyId, worldPosition }) => {
      const record = enemyRecords.get(enemyId);
      enemyRecords.delete(enemyId, { dispose: true });
      if (record?.kind !== 'bolt') {
        effects?.spawnRing(worldPosition, hdr(AMBER_WARNING, 0.9), 2.0, 0.25);
      }
    }),
  );

  offs.push(
    bus.on('reject', () => {
      feel.shake(0.28, SKYHOOK_SHAKE);
    }),
  );

  offs.push(
    bus.on('playerhit', ({ damage }) => {
      damageUniform.value = Math.min(0.65, 0.34 + damage * 0.1);
      feel.shake(damage >= 2 ? 1.45 : 0.85, SKYHOOK_SHAKE);
      feel.kickFov(-3.2, { decay: 5.2 });
      if (environment) {
        const bow = environment.getClimberBowWorld(_bowWorld);
        effects?.burstDebris(bow, damage >= 2 ? 26 : 14, HAZARD_ORANGE, 12, 0.85, 16);
        effects?.spawnRing(bow, hdr(SIGNAL_RED, 1.65), 3.6, 0.34);
      }
    }),
  );

  offs.push(
    bus.on('beat', ({ isDownbeat }) => {
      beatPulse = isDownbeat ? 1.0 : 0.45;
    }),
  );

  return () => {
    for (const off of offs) off();
  };
}

export function updateCameraEffects(dt: number, context: CameraEffectsContext) {
  const { runTime, running, feel } = context;
  if (!running) {
    feel.update(dt, { shake: SKYHOOK_SHAKE });
    return;
  }
  const speed = speedFactorAt(runTime);
  // Subtle speed-driven FOV stretch: pulls wider during cloud break & stratosphere cruise,
  // settles calmly during orbital docking deceleration.
  const fovTarget = MathUtils.clamp((speed - 0.95) * 9.5, -4.5, 7.0);
  feel.setFovOffset(fovTarget, { response: 3.5 });
  feel.update(dt, { shake: SKYHOOK_SHAKE });
}

export function updateVisuals(dt: number, context: VisualUpdateContext) {
  const { camera, elapsed, runTime, runProgress, running, telemetry } = context;
  elapsedNow = elapsed;
  beatPulse = Math.max(0, beatPulse - dt * 3.8);

  // Decay post-fx flashes smoothly
  flashUniform.value = Math.max(0, flashUniform.value - dt * 1.45);
  damageUniform.value = Math.max(0, damageUniform.value - dt * 2.8);

  // Cloud-deck breakthrough atmospheric mist veil (peaks softly around t = 15.8s)
  const mistPeak = running
    ? Math.exp(-Math.pow((runTime - (CLOUD_BREAK_TIME + 0.8)) / 1.05, 2)) * 0.28
    : 0;
  cloudMistUniform.value = mistPeak;

  // Update environment (sky ramp, stars, curved planet, tether pylons, climber car, clouds, station)
  environment?.update(
    dt,
    elapsed,
    runTime,
    runProgress,
    running,
    camera.position,
    camera.quaternion,
    telemetry,
  );

  // Animate active enemies, lock brackets, armor states, and collect car-threat laser origins
  const threatOrigins: Vector3[] = [];
  for (const record of enemyRecords.values()) {
    const mesh = record.mesh;
    // Smooth spawn scale-in
    const bornAt = record.bornAt ?? elapsed;
    const grow = MathUtils.clamp((elapsed - bornAt) / 0.22, 0.001, 1);
    const scaleEase = 1 - (1 - grow) * (1 - grow);
    mesh.scale.setScalar(scaleEase);

    // Per-kind mechanical animations
    if (record.kind === 'squall') {
      const rotors = mesh.userData.rotors as Group[] | undefined;
      if (rotors) {
        rotors[0].rotation.z += dt * 18;
        rotors[1].rotation.z -= dt * 18;
      }
    } else if (record.kind === 'vane') {
      const puffMat = mesh.userData.rcsPuffMat as MeshBasicMaterial | undefined;
      if (puffMat) {
        const burn = (mesh.userData.thrusterBurn as number | undefined) ?? 0;
        puffMat.opacity = burn > 0.5 ? 0.72 : 0;
      }
    } else if (record.kind === 'sentinel') {
      const armor = mesh.userData.armorGroup as Group | undefined;
      if (armor) armor.visible = ((mesh.userData.stageIndex as number | undefined) ?? 0) === 0;
      const collar = mesh.userData.collar as Mesh | undefined;
      if (collar) collar.rotation.z += dt * 1.6;
    } else if (record.kind === 'derrick') {
      animateDerrickCoreMesh(mesh, elapsed, dt);
    }

    // Track enemies currently diving/ratcheting toward the climber car!
    if (mesh.userData.targetingCar === true) {
      threatOrigins.push(mesh.position);
      const beacon = mesh.userData.beacon as MeshBasicMaterial | undefined;
      if (beacon) {
        const strobe = Math.sin(elapsed * 22) > 0 ? 2.1 : 0.55;
        beacon.color.copy(hdr(HAZARD_ORANGE, strobe));
      }
    }

    // Handle hit flash / denied flash / locked highlight on enemy parts
    const denied = typeof mesh.userData.deniedUntil === 'number' && elapsed < mesh.userData.deniedUntil;
    if (mesh.userData.isLetter) {
      if (!denied && typeof mesh.userData.deniedUntil === 'number') {
        mesh.userData.deniedUntil = undefined;
        setLetterDenied(mesh, false);
      }
    } else {
      const hitFlash = typeof mesh.userData.hitFlashUntil === 'number' && elapsed < mesh.userData.hitFlashUntil;
      const tintParts = mesh.userData.tintParts as TintPart[] | undefined;
      if (tintParts) {
        for (const part of tintParts) {
          if (denied) part.material.color.copy(hdr(SIGNAL_RED, 1.55));
          else if (hitFlash) part.material.color.copy(hdr(TUNGSTEN_WHITE, 1.75));
          else if (mesh.userData.locked) part.material.color.copy(part.base).lerp(AMBER_WARNING, 0.32);
          else part.material.color.copy(part.base);
        }
      }
    }

    if (record.lockBracket) {
      record.lockBracket.rotation.z += dt * 1.8;
      const pulse = 1 + beatPulse * 0.1;
      record.lockBracket.scale.setScalar(pulse);
    }
  }

  // Update hazard-orange car-threat targeting lasers
  if (effects && environment) {
    const bow = environment.getClimberBowWorld(_bowWorld);
    effects.updateThreatBeams(running ? threatOrigins : [], bow, elapsed);
  }

  // Drop warm tungsten contrail pips behind player homing shots
  trailAccumulator += dt;
  if (trailAccumulator >= 0.035) {
    trailAccumulator = 0;
    for (const proj of projectileRecords.values()) {
      effects?.dropTrail(proj.mesh.position, AMBER_WARNING);
    }
  }

  effects?.update(dt, camera.quaternion);
}
