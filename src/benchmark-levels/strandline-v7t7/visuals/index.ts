import {
  AdditiveBlending,
  CircleGeometry,
  Color,
  DoubleSide,
  Group,
  MathUtils,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  OctahedronGeometry,
  PlaneGeometry,
  Quaternion,
  RingGeometry,
  Vector3,
} from 'three';
import type { CatmullRomCurve3, Object3D, PerspectiveCamera, Scene } from 'three';
import type { CameraFeelRig, CameraFeelShakeOptions } from '../../../engine/camera-feel';
import { colorForLockCount, MAX_LOCKS } from '../../../engine/locks';
import { createPendingVisualRecords } from '../../../engine/visual-kit';
import type { EventBus } from '../../../events';
import { RING_SEGMENTS, storyFor, type Latch, type Story } from '../story';
import { BAR_SECONDS, BEAT_SECONDS, STRANDLINE_BARS, STRANDLINE_DURATION } from '../timing';
import { PARENT_POSITION, SWIM, latchPosition, railSpeedAt, worldClock } from '../world';
import { PUMP_TELEGRAPH } from '../parent';
import { createBossRig, type BossMode, type BossRig } from './boss';
import { createEffects, type Effects } from './effects';
import {
  animateBrood,
  animateLeech,
  animateMite,
  animateParentCore,
  animateSac,
  animateSpore,
  createBroodMesh,
  createLeechMesh,
  createMiteMesh,
  createParentCoreMesh,
  createSacMesh,
  createSporeMesh,
  type ParasitePalette,
  type ParasiteRig,
} from './enemies';
import { createEnvironmentInternal, type Environment } from './environment';
import { createLetterMesh, styleLetter, type LetterPalette } from './letters';
import {
  BRUISE,
  BRUISE_DARK,
  BRUISE_LIGHT,
  JELLY_CORE,
  JELLY_GOLD,
  JELLY_GREEN,
  LETTER_PLATE,
  LOCK_GRADIENT,
  PLAYER_GOLD,
  PLAYER_WHITE,
  SICK_MAGENTA,
  SICK_VIOLET,
  SUN_GLOW,
  WATER_ABYSS,
  WATER_DEEP,
  WATER_MID,
  WATER_TOP,
  hdr,
} from './palette';
import { flashUniform, murkUniform, sickUniform } from './post-fx';

// Spine: Strandline's look and its event choreography.
//
// The picture is three things. The water is clear blue-green, lit from above.
// The animal glows green into gold, and how brightly depends on how much of
// it you have freed: every kill sends light racing down the strand the
// parasite was clamped to, and the whole forest brightens with the running
// total. The parasites are the only violet in the frame, and the player is
// the only white: sunlight, aimed.

const PARASITE: ParasitePalette = {
  body: BRUISE,
  bodyLight: BRUISE_LIGHT,
  bodyDark: BRUISE_DARK,
  glow: SICK_VIOLET,
  hot: SICK_MAGENTA,
  flash: new Color(1, 0.86, 1),
};

const LETTERS: LetterPalette = {
  dot: hdr(JELLY_GOLD, 1.25),
  dotLocked: hdr(PLAYER_WHITE, 1.9),
  dotDenied: hdr(SICK_MAGENTA, 1.7),
  plate: LETTER_PLATE,
  rim: hdr(JELLY_GREEN, 0.75),
  rimLocked: hdr(PLAYER_GOLD, 1.2),
};

// How far you can see down the strands, section by section. The water clears
// when the rail swings wide, closes in again in the thicket, and opens for
// good when the animal comes free.
const HAZE_KEYS: Array<[atBar: number, strandHaze: number, thicken: number, bellHaze: number]> = [
  [0, 0.0135, 0, 0.0085],
  [STRANDLINE_BARS.strands, 0.012, 0, 0.0085],
  [STRANDLINE_BARS.vista - 0.7, 0.011, 0, 0.008],
  [STRANDLINE_BARS.vista + 0.5, 0.0042, 0.0016, 0.0019],
  [STRANDLINE_BARS.thicket - 0.8, 0.0046, 0.0016, 0.0019],
  [STRANDLINE_BARS.thicket + 0.3, 0.0125, 0, 0.007],
  [STRANDLINE_BARS.emergence - 0.4, 0.012, 0, 0.006],
  [STRANDLINE_BARS.parent, 0.0066, 0.0008, 0.0023],
  [STRANDLINE_BARS.end, 0.0066, 0.0008, 0.0023],
];
// Which segment of its ring each hatchling feeds: the one nearest its place
// in the formation, so the feeding filaments fan out instead of crossing.
const SEGMENT_FOR_BROOD = [
  [2, 3, 1, 4, 0],
  [0, 1, 2, 3, 4, 5],
  [1, 0, 5, 2, 3, 4],
];
const segmentFor = (ring: number, index: number) => SEGMENT_FOR_BROOD[ring]?.[index] ?? index;

const RELEASE_HAZE = 0.0011;
const RELEASE_THICKEN = 0.0034;
const RELEASE_BELL_HAZE = 0.0005;
const CLEANSE_SECONDS = 5.2; // how long the clean light takes to run the whole trail
const CLEANSE_REACH = 560;
const TEAR_SECONDS = 2.5;
const SPAWN_POP_SECONDS = 0.32;

const SHAKE: CameraFeelShakeOptions = {
  decay: 2.2,
  maxTrauma: 1.6,
  pitchDegrees: 0.4,
  yawDegrees: 0.34,
  rollDegrees: 0.9,
  frequency: 6.5,
  smoothing: 16,
};

type EnemyRecord = {
  mesh: Group;
  kind: string;
  bornAt: number;
  flashUntil: number;
  deniedAt: number;
  home: Latch | null;
  /** Last seen clamped to / coiled round its strand. */
  clinging: boolean;
  /** Last seen rearing back to strike. */
  rearing: boolean;
};

type LockMark = {
  group: Group;
  material: MeshBasicMaterial;
  owner: EnemyRecord | null;
  age: number;
};

export type VisualContext = {
  camera: PerspectiveCamera;
  elapsed: number;
  running: boolean;
};

let environment: Environment | null = null;
let effects: Effects | null = null;
let bossRig: BossRig | null = null;
let story: Story | null = null;
let feel: CameraFeelRig | null = null;
let reticleRef: Group | null = null;

let elapsedNow = 0;
let runTimeNow = 0;
let runActive = false;
let beatBase = 0;
let beatBaseAt = -Infinity;
let vitalityShown = 0.3;
let volleyGlow = 0;
let cleansedAt = -1; // elapsed seconds
let lostAt = -1;
let flinchUntil = -1;
let bossSeenAt = -1;
let bankRoll = 0;
let speedFov = 0;
let bareShown = false;
const finaleOrigin = new Vector3();
let finaleCaptured = false;
const lastKillPosition = new Vector3();
const animalOffset = new Vector3();

const enemyRecords = createPendingVisualRecords<Group, EnemyRecord>({
  createRecord: (mesh) => ({ mesh, kind: 'mite', bornAt: elapsedNow, flashUntil: -1, deniedAt: -10, home: null, clinging: true, rearing: false }),
});
const projectileRecords = createPendingVisualRecords<Object3D, Object3D>({ createRecord: (mesh) => mesh });
const lockMarks: LockMark[] = [];

// ---- construction ---------------------------------------------------------------

export function createEnvironment(scene: Scene, bus: EventBus) {
  // A fresh mount: nothing carried over from a previous one.
  enemyRecords.clear({ pending: true });
  projectileRecords.clear({ pending: true });
  reticleRef = null;
  vitalityShown = 0.3;
  story = storyFor(bus);
  environment = createEnvironmentInternal(scene, {
    waterTop: WATER_TOP,
    waterMid: WATER_MID,
    waterDeep: WATER_DEEP,
    waterAbyss: WATER_ABYSS,
    sun: SUN_GLOW,
    green: JELLY_GREEN,
    gold: JELLY_GOLD,
    core: JELLY_CORE,
    sick: SICK_VIOLET,
    sickHot: SICK_MAGENTA,
  });
  effects = createEffects(scene);
  bossRig = createBossRig(PARASITE, RING_SEGMENTS);
  environment.animal.add(bossRig.group);

  // Lock markers: six locks, so a handful of markers, built once.
  lockMarks.length = 0;
  const ringGeometry = new RingGeometry(0.93, 1, 40);
  const tickGeometry = new PlaneGeometry(0.075, 0.36);
  for (let i = 0; i < MAX_LOCKS + 2; i += 1) {
    const material = new MeshBasicMaterial({ color: 0xffffff, transparent: true, blending: AdditiveBlending, depthWrite: false, depthTest: false, fog: false, side: DoubleSide });
    const group = new Group();
    group.add(new Mesh(ringGeometry, material));
    // Six petals pointing in: the reticle's own flower, closed on the target.
    for (let p = 0; p < 6; p += 1) {
      const tick = new Mesh(tickGeometry, material);
      const angle = (p / 6) * Math.PI * 2;
      tick.position.set(Math.cos(angle) * 1.22, Math.sin(angle) * 1.22, 0);
      tick.rotation.z = angle + Math.PI / 2;
      group.add(tick);
    }
    group.visible = false;
    group.renderOrder = 20;
    group.userData.raildIgnoreOcclusion = true;
    scene.add(group);
    lockMarks.push({ group, material, owner: null, age: 0 });
  }

  resetRunState();
  return environment.root;
}

export function createEnemyMesh(kind: string, letter?: string) {
  const inner = buildEnemy(kind, letter);
  const mesh = new Group();
  mesh.add(inner);
  mesh.userData.rig = inner.userData.rig;
  mesh.userData.kind = kind;
  if (inner.userData.isLetter) {
    mesh.userData.isLetter = true;
    mesh.userData.letterGroup = inner;
  } else {
    mesh.scale.setScalar(0.001);
  }
  enemyRecords.enqueue(mesh);
  return mesh;
}

function buildEnemy(kind: string, letter?: string): Group {
  switch (kind) {
    case 'letter':
      return createLetterMesh(letter ?? 'A', LETTERS);
    case 'mite':
      return createMiteMesh(PARASITE);
    case 'leech':
      return createLeechMesh(PARASITE);
    case 'sac':
      return createSacMesh(PARASITE);
    case 'spore':
      return createSporeMesh(PARASITE);
    case 'brood':
      return createBroodMesh(PARASITE);
    case 'parent':
      return createParentCoreMesh(PARASITE);
    default:
      // The crown director: never on screen.
      return new Group();
  }
}

export function setEnemyLocked(mesh: Object3D, locked: boolean, lockCount?: number) {
  mesh.userData.locked = locked;
  if (locked && lockCount !== undefined) mesh.userData.lockCount = lockCount;
}

export function setEnemyDenied(mesh: Object3D) {
  mesh.userData.deniedAt = elapsedNow;
  effects?.ring(mesh.position, hdr(SICK_MAGENTA, 1.5), 2.6, 1.3, 0.3);
}

// The player's shot: a needle of sunlight.
const needleCore = new OctahedronGeometry(0.3, 0);
needleCore.scale(0.4, 0.4, 2.8);
const needleShell = new OctahedronGeometry(0.5, 0);
needleShell.scale(0.5, 0.5, 2.3);

export function createProjectileMesh() {
  const group = new Group();
  group.add(new Mesh(needleCore, new MeshBasicMaterial({ color: hdr(PLAYER_WHITE, 2.6), fog: false })));
  group.add(new Mesh(needleShell, new MeshBasicMaterial({ color: hdr(PLAYER_GOLD, 0.9), transparent: true, blending: AdditiveBlending, depthWrite: false, fog: false })));
  projectileRecords.enqueue(group);
  return group;
}

// ---- reticle ----------------------------------------------------------------------

// A six-petalled flower: one petal lights per lock, and the sixth closes it.
export function createReticle() {
  const group = new Group();
  const additive = (color: Color) => new MeshBasicMaterial({ color: color.clone(), transparent: true, blending: AdditiveBlending, depthWrite: false, depthTest: false, fog: false, side: DoubleSide });

  const ringMaterial = additive(hdr(PLAYER_WHITE, 1.1));
  const ring = new Mesh(new RingGeometry(0.6, 0.65, 48), ringMaterial);
  // A thin dark keyline so the ring holds against sunlit water with bloom off.
  const keyline = new Mesh(new RingGeometry(0.65, 0.71, 48), new MeshBasicMaterial({ color: 0x021820, transparent: true, opacity: 0.55, depthWrite: false, depthTest: false, fog: false, side: DoubleSide }));
  const dotMaterial = additive(hdr(PLAYER_WHITE, 1.8));
  const dot = new Mesh(new CircleGeometry(0.05, 14), dotMaterial);

  const petals = new Group();
  const petalGeometry = new CircleGeometry(1, 14);
  const petalMaterials: MeshBasicMaterial[] = [];
  for (let i = 0; i < MAX_LOCKS; i += 1) {
    const material = additive(hdr(PLAYER_WHITE, 0.3));
    const petal = new Mesh(petalGeometry, material);
    const angle = Math.PI / 2 - (i / MAX_LOCKS) * Math.PI * 2;
    petal.position.set(Math.cos(angle) * 0.92, Math.sin(angle) * 0.92, 0);
    petal.rotation.z = angle;
    petal.scale.set(0.17, 0.085, 1);
    petals.add(petal);
    petalMaterials.push(material);
  }

  group.add(keyline, ring, petals, dot);
  group.renderOrder = 30;
  group.userData.ringMaterial = ringMaterial;
  group.userData.dotMaterial = dotMaterial;
  group.userData.petals = petals;
  group.userData.petalMaterials = petalMaterials;
  group.userData.lockCount = 0;
  group.userData.active = false;
  group.userData.pop = 0;
  reticleRef = group;
  return group;
}

export function setReticleActive(reticle: Object3D, active: boolean, lockCount: number) {
  const previous = reticle.userData.lockCount as number;
  if (lockCount > previous) reticle.userData.pop = 1;
  reticle.userData.lockCount = lockCount;
  reticle.userData.active = active;
}

function updateReticle(dt: number) {
  const reticle = reticleRef;
  if (!reticle) return;
  const lockCount = reticle.userData.lockCount as number;
  const active = reticle.userData.active as boolean;
  const pop = (reticle.userData.pop = Math.max(0, (reticle.userData.pop as number) - dt * 5));
  const denied = Math.max(0, 1 - (elapsedNow - ((reticle.userData.deniedAt as number | undefined) ?? -10)) / 0.35);
  const full = lockCount >= MAX_LOCKS;
  const charge = lockCount > 0 ? colorForLockCount(lockCount, LOCK_GRADIENT) : PLAYER_WHITE;

  reticle.scale.setScalar(1 + lockCount * 0.045 + (active ? 0.06 : 0) + pop * 0.16);
  const petals = reticle.userData.petals as Group;
  petals.rotation.z += dt * (active ? 0.9 : 0.25) * (full ? 3 : 1);
  if (denied > 0) petals.rotation.z += Math.sin(elapsedNow * 70) * 0.06 * denied;

  const ringMaterial = reticle.userData.ringMaterial as MeshBasicMaterial;
  ringMaterial.color.copy(denied > 0 ? SICK_MAGENTA : charge).multiplyScalar((active ? 1.5 : 1.0) + pop * 0.6);
  (reticle.userData.dotMaterial as MeshBasicMaterial).color.copy(PLAYER_WHITE).multiplyScalar(active ? 2.2 : 1.6);
  const materials = reticle.userData.petalMaterials as MeshBasicMaterial[];
  materials.forEach((material, index) => {
    const lit = index < lockCount;
    const newest = index === lockCount - 1;
    material.color
      .copy(lit ? charge : PLAYER_WHITE)
      .multiplyScalar(lit ? 1.5 + (newest ? pop * 1.2 : 0) + (full ? 0.5 + Math.sin(elapsedNow * 18) * 0.3 : 0) : active ? 0.34 : 0.2);
    const petal = petals.children[index];
    petal.scale.set(lit ? 0.2 : 0.15, lit ? 0.105 : 0.07, 1);
  });
}

// ---- event wiring ----------------------------------------------------------------------

function resetRunState() {
  cleansedAt = -1;
  lostAt = -1;
  flinchUntil = -1;
  bossSeenAt = -1;
  volleyGlow = 0;
  finaleCaptured = false;
  bareShown = false;
  bankRoll = 0;
  animalOffset.set(0, 0, 0);
  flashUniform.value = 0;
  sickUniform.value = 0;
  bossRig?.reset();
  for (const mark of lockMarks) {
    mark.owner = null;
    mark.group.visible = false;
  }
}

function strandAnswer(record: EnemyRecord, scale: number) {
  // The strand the parasite was clamped to lights up clean and the light
  // runs both ways along it: toward the crown and out toward the tip.
  if (!record.home || !effects) return;
  const at = latchPosition(record.home, new Vector3());
  effects.ring(at, hdr(JELLY_GREEN, 1.4), 0.4, 3.4 * scale, 0.5);
  effects.strandPulse(record.home, hdr(JELLY_GOLD, 1.7), -64, 1.6, 0.8 * scale);
  effects.strandPulse(record.home, hdr(JELLY_GREEN, 1.6), 58, 1.4, 0.72 * scale);
}

const KILL_BURST: Record<string, { chunks: number; size: number; motes: number; ring: number }> = {
  mite: { chunks: 7, size: 0.34, motes: 18, ring: 4.2 },
  leech: { chunks: 10, size: 0.36, motes: 22, ring: 4.8 },
  sac: { chunks: 14, size: 0.46, motes: 30, ring: 6.2 },
  spore: { chunks: 3, size: 0.2, motes: 10, ring: 2.6 },
  brood: { chunks: 5, size: 0.28, motes: 16, ring: 3.8 },
  parent: { chunks: 0, size: 0, motes: 0, ring: 0 },
  letter: { chunks: 0, size: 0, motes: 12, ring: 2.6 },
};

export function installVisualEventHandlers(bus: EventBus, _scene: Scene, cameraFeel: CameraFeelRig) {
  feel = cameraFeel;
  const liveStory = storyFor(bus);
  story = liveStory;

  bus.on('runstart', () => {
    // Coming back from an ending, the world snaps to its starting state under a wash of light.
    const fromEnding = cleansedAt >= 0 || lostAt >= 0;
    resetRunState();
    if (fromEnding) flashUniform.value = 0.7;
    effects?.reset();
    runActive = true;
    runTimeNow = 0;
  });

  bus.on('runend', ({ died }) => {
    runActive = false;
    if (died) sickUniform.value = 1.2;
  });

  bus.on('beat', ({ beatNumber }) => {
    beatBase = beatNumber;
    beatBaseAt = elapsedNow;
  });

  bus.on('spawn', ({ enemyId, kind, worldPosition }) => {
    const record = enemyRecords.claim(enemyId);
    if (!record || !effects) return;
    record.kind = kind;
    record.bornAt = elapsedNow;
    record.home = liveStory.state.homes.get(enemyId) ?? null;
    if (kind === 'mite' || kind === 'leech' || kind === 'sac') {
      // Something on the strand ahead wakes: a sick little flare where it clings.
      effects.ring(worldPosition, hdr(SICK_VIOLET, 1.3), 0.3, kind === 'sac' ? 3.4 : 2.4, 0.5);
      effects.flash(worldPosition, hdr(SICK_MAGENTA, 0.7), 0.2, 1.3, 0.25);
    } else if (kind === 'spore') {
      effects.flash(worldPosition, hdr(SICK_MAGENTA, 1.2), 0.3, 1.8, 0.2);
      effects.burst({ position: worldPosition, color: hdr(SICK_MAGENTA, 1.2), count: 6, speed: 5, size: 0.14, life: 0.4 });
    } else if (kind === 'parent') {
      effects.ring(worldPosition, hdr(SICK_MAGENTA, 1.6), 1, 9, 0.7);
      effects.flash(worldPosition, hdr(PARASITE.flash, 1.0), 1, 5, 0.3);
    }
  });

  bus.on('lock', ({ enemyId, worldPosition, lockCount }) => {
    if (!effects) return;
    const color = colorForLockCount(lockCount, LOCK_GRADIENT);
    // The marker closes on the target like a sea anemone shutting.
    effects.ring(worldPosition, hdr(color, 1.4), 3.4, 1.5, 0.2);
    effects.burst({ position: worldPosition, color: hdr(color, 1.1), count: 3, speed: 3, size: 0.12, life: 0.3 });
    const record = enemyRecords.get(enemyId);
    if (record) record.flashUntil = Math.max(record.flashUntil, elapsedNow + 0.1);
    if (lockCount >= MAX_LOCKS) {
      effects.ring(worldPosition, hdr(JELLY_CORE, 1.5), 1.2, 5.5, 0.4);
      feel?.kickFov(-0.9, { decay: 7 });
    }
  });

  bus.on('unlock', ({ worldPosition }) => {
    effects?.flash(worldPosition, hdr(PLAYER_WHITE, 0.4), 0.9, 1.5, 0.14);
  });

  bus.on('fire', ({ projectileId, worldPosition, volleySize, indexInVolley }) => {
    projectileRecords.claim(projectileId);
    if (!effects) return;
    effects.flash(worldPosition, hdr(PLAYER_WHITE, 1.3), 0.25, 1.1, 0.12);
    effects.burst({ position: worldPosition, color: hdr(PLAYER_GOLD, 1.1), count: 3, speed: 4, size: 0.1, life: 0.25 });
    if ((indexInVolley ?? 0) === 0) feel?.kickFov(0.35 + volleySize * 0.24, { decay: 5.5 });
  });

  bus.on('hit', ({ enemyId, projectileId, worldPosition, lethal }) => {
    projectileRecords.delete(projectileId);
    if (!effects) return;
    effects.flash(worldPosition, hdr(PLAYER_WHITE, 1.5), 0.3, 1.9, 0.14);
    effects.burst({ position: worldPosition, color: hdr(PLAYER_GOLD, 1.3), count: 6, speed: 9, size: 0.13, life: 0.3 });
    if (lethal) return;
    const record = enemyRecords.get(enemyId);
    if (!record) return;
    // Wounded, not dead: the body flares and sheds a little of itself.
    record.flashUntil = elapsedNow + 0.28;
    effects.chunks(worldPosition, BRUISE_LIGHT, record.kind === 'parent' ? 8 : 5, 7, 0.3, 0.9);
    effects.ring(worldPosition, hdr(PARASITE.flash, 1.2), 0.6, record.kind === 'parent' ? 5 : 3, 0.3);
    if (record.kind === 'parent') feel?.shake(0.3, SHAKE);
  });

  bus.on('stage', ({ worldPosition }) => {
    if (!effects) return;
    // Half its grip torn away.
    effects.chunks(worldPosition, BRUISE_DARK, 18, 13, 0.55, 1.4);
    effects.ring(worldPosition, hdr(SICK_MAGENTA, 1.8), 1, 11, 0.6);
    effects.burst({ position: worldPosition, color: hdr(SICK_MAGENTA, 1.5), count: 26, speed: 15, size: 0.2, life: 0.8 });
    feel?.shake(0.7, SHAKE);
    feel?.kickFov(2.2, { decay: 3.5 });
    flashUniform.value = Math.max(flashUniform.value, 0.22);
  });

  bus.on('kill', ({ enemyId, worldPosition, indexInVolley, letter }) => {
    const record = enemyRecords.get(enemyId);
    enemyRecords.delete(enemyId);
    if (!effects) return;
    lastKillPosition.copy(worldPosition);
    const kind = letter !== undefined ? 'letter' : record?.kind ?? 'mite';
    const spec = KILL_BURST[kind] ?? KILL_BURST.mite;
    const chain = 1 + Math.min(5, indexInVolley ?? 0) * 0.11;
    if (kind === 'letter') {
      // A word going out: gold light and a ring, nothing dies.
      effects.burst({ position: worldPosition, color: hdr(JELLY_GOLD, 1.5), count: spec.motes, speed: 7, size: 0.16, life: 0.7, rise: 2 });
      effects.ring(worldPosition, hdr(JELLY_CORE, 1.3), 0.5, spec.ring, 0.4);
      return;
    }
    if (kind === 'parent') return; // the cleansing handles it
    // The parasite comes apart: dark pieces that sink, its sick light going out…
    effects.chunks(worldPosition, BRUISE, spec.chunks, 8 * chain, spec.size, 1.3);
    effects.burst({ position: worldPosition, color: hdr(SICK_MAGENTA, 1.3), count: Math.round(spec.motes * 0.5), speed: 9 * chain, size: 0.17, life: 0.45 });
    effects.flash(worldPosition, hdr(PARASITE.flash, 1.7), 0.5, spec.ring * 0.8, 0.18);
    // …and the animal's own light coming back where it was: green-gold, rising.
    effects.burst({ position: worldPosition, color: hdr(JELLY_CORE, 1.6), count: spec.motes, speed: 6.5 * chain, size: 0.2, life: 1.2, rise: 3.2, drag: 3 });
    effects.ring(worldPosition, hdr(JELLY_GOLD, 1.3 * chain), 0.5, spec.ring * chain, 0.45);
    if (record) strandAnswer(record, chain);
    volleyGlow = Math.min(1.6, volleyGlow + 0.22);
  });

  bus.on('miss', ({ enemyId, worldPosition }) => {
    const record = enemyRecords.get(enemyId);
    enemyRecords.delete(enemyId);
    if (!effects || !record || !runActive) return;
    if (record.kind === 'crown' || record.kind === 'spore') return;
    // It got past you: a dim sick smear, left behind in the water.
    effects.burst({ position: worldPosition, color: hdr(SICK_VIOLET, 0.8), count: 5, speed: 2.5, size: 0.16, life: 0.7, rise: -1.2 });
    effects.ring(worldPosition, hdr(SICK_VIOLET, 0.6), 1.2, 0.3, 0.4);
  });

  bus.on('reject', () => {
    if (reticleRef) reticleRef.userData.deniedAt = elapsedNow;
    sickUniform.value = Math.max(sickUniform.value, 0.3);
    feel?.shake(0.16, SHAKE);
  });

  bus.on('volley', ({ size, kills }) => {
    if (!effects || size < 4 || kills < size) return;
    // A clean sweep: the whole forest answers.
    volleyGlow = 1.6;
    effects.ring(lastKillPosition, hdr(JELLY_CORE, 1.5), 1.5, size >= MAX_LOCKS ? 16 : 9, 0.7);
    if (size >= MAX_LOCKS) {
      // Full bloom.
      effects.ring(lastKillPosition, hdr(PLAYER_GOLD, 1.3), 0.8, 24, 1.0);
      effects.burst({ position: lastKillPosition, color: hdr(JELLY_GOLD, 1.6), count: 36, speed: 14, size: 0.2, life: 1.4, rise: 3, drag: 2.2 });
      flashUniform.value = Math.max(flashUniform.value, 0.1);
      feel?.kickFov(2.4, { decay: 3 });
    }
  });

  bus.on('playerhit', () => {
    sickUniform.value = 1;
    feel?.shake(1.0, SHAKE);
    feel?.kickFov(-2.6, { decay: 4 });
  });

  bus.on('bossphase', ({ phase }) => {
    if (phase === 'summoned') bossSeenAt = elapsedNow;
  });

  // ---- the story channel ----

  liveStory.on('pump', ({ count }) => {
    if (!effects) return;
    const at = PARENT_POSITION.clone().add(animalOffset);
    effects.ring(at, hdr(SICK_MAGENTA, 1.4), 2.5, 9 + count, 0.55);
    effects.burst({ position: at.clone().add(new Vector3(0, 0, 3)), color: hdr(SICK_VIOLET, 1.3), count: 20, speed: 11, size: 0.2, life: 0.7 });
    feel?.shake(0.3, SHAKE);
  });

  liveStory.on('websegment', ({ ring, index }) => {
    if (!effects || !bossRig) return;
    const segment = segmentFor(ring, index);
    bossRig.witherSegment(ring, segment);
    const at = bossRig.segmentAnchor(ring, segment, new Vector3());
    effects.flash(at, hdr(PARASITE.flash, 1.6), 0.5, 3.4, 0.2);
    effects.burst({ position: at, color: hdr(SICK_VIOLET, 1.2), count: 12, speed: 6, size: 0.15, life: 0.9, rise: -2.4 });
  });

  liveStory.on('ringdead', ({ ring, ringsLeft }) => {
    if (!effects) return;
    // A whole ring of webbing lets go: the crown gets some of its light back.
    const at = PARENT_POSITION.clone().add(new Vector3(0, 0, 6));
    effects.ring(at, hdr(PARASITE.flash, 1.5), 3, 15 - ring * 3, 0.6);
    effects.ring(at, hdr(JELLY_CORE, 1.4), 1, 20 - ring * 3, 0.95);
    effects.burst({ position: at, color: hdr(JELLY_GOLD, 1.5), count: 30, speed: 12, size: 0.2, life: 1.3, rise: 3.4, drag: 2.4 });
    feel?.shake(0.45, SHAKE);
    feel?.kickFov(1.6, { decay: 3.2 });
    flashUniform.value = Math.max(flashUniform.value, ringsLeft === 0 ? 0.24 : 0.12);
    volleyGlow = 1.6;
  });

  liveStory.on('flinch', ({ seconds }) => {
    flinchUntil = elapsedNow + seconds;
  });

  liveStory.on('cleansed', () => {
    cleansedAt = elapsedNow;
    if (!effects) return;
    const at = PARENT_POSITION.clone().add(new Vector3(0, 0, 4));
    // Torn loose. Sunlight, then the animal's own light pouring back in.
    flashUniform.value = 0.8;
    feel?.shake(1.3, SHAKE);
    feel?.kickFov(4.5, { decay: 1.6 });
    effects.chunks(at, BRUISE, 40, 18, 0.7, 2.2);
    effects.chunks(at, BRUISE_DARK, 30, 11, 0.5, 2.6);
    effects.burst({ position: at, color: hdr(SICK_MAGENTA, 1.6), count: 50, speed: 22, size: 0.24, life: 0.9 });
    effects.burst({ position: at, color: hdr(JELLY_CORE, 1.7), count: 90, speed: 17, size: 0.24, life: 2.4, rise: 3, drag: 1.8 });
    for (const [radius, life] of [[14, 0.6], [30, 1.0], [52, 1.5]] as const) effects.ring(at, hdr(JELLY_CORE, 1.6), 1, radius, life);
  });

  liveStory.on('lost', () => {
    lostAt = elapsedNow;
    bossRig?.regrow();
    sickUniform.value = 0.9;
    feel?.shake(0.5, SHAKE);
  });
}

// ---- per-frame --------------------------------------------------------------------------

function sampleHaze(runTime: number) {
  const atBar = runTime / BAR_SECONDS;
  for (let i = 1; i < HAZE_KEYS.length; i += 1) {
    if (atBar <= HAZE_KEYS[i][0]) {
      const [b0, h0, t0, g0] = HAZE_KEYS[i - 1];
      const [b1, h1, t1, g1] = HAZE_KEYS[i];
      const k = MathUtils.smoothstep((atBar - b0) / Math.max(0.001, b1 - b0), 0, 1);
      return { haze: MathUtils.lerp(h0, h1, k), thicken: MathUtils.lerp(t0, t1, k), bellHaze: MathUtils.lerp(g0, g1, k) };
    }
  }
  const last = HAZE_KEYS[HAZE_KEYS.length - 1];
  return { haze: last[1], thicken: last[2], bellHaze: last[3] };
}

const flashColor = new Color();
const scratchColor = new Color();
const tetherScratch: Array<{ ring: number; index: number; position: Vector3 }> = [];
const staleScratch: EnemyRecord[] = [];

const viewerPosition = new Vector3();
function viewerDistance(mesh: Object3D) {
  return mesh.position.distanceTo(viewerPosition);
}

function styleParasite(record: EnemyRecord, time: number) {
  const mesh = record.mesh;
  const rig = mesh.userData.rig as ParasiteRig | undefined;
  if (!rig) return;

  switch (record.kind) {
    case 'mite':
      animateMite(mesh, time);
      break;
    case 'leech':
      animateLeech(mesh);
      break;
    case 'sac':
      animateSac(mesh, time);
      break;
    case 'spore':
      animateSpore(mesh, time);
      break;
    case 'brood':
      animateBrood(mesh, time);
      break;
    case 'parent':
      animateParentCore(mesh, time);
      break;
    default:
      break;
  }

  // Letting go of the strand: a puff of the stuff it was clamped on with.
  const clinging = mesh.userData.latched === 1 || mesh.userData.coiled === 1;
  if (record.clinging && !clinging && (record.kind === 'mite' || record.kind === 'leech') && effects) {
    effects.ring(mesh.position, hdr(SICK_VIOLET, 1.2), 0.4, 2.2, 0.3);
    effects.burst({ position: mesh.position, color: hdr(SICK_VIOLET, 1.1), count: 6, speed: 4, size: 0.13, life: 0.5, rise: -0.8 });
  }
  record.clinging = clinging;
  // Rearing back to bite: a warning that closes on it.
  const rearing = ((mesh.userData.lunge as number | undefined) ?? 0) > 0.02;
  if (rearing && !record.rearing && effects) {
    effects.ring(mesh.position, hdr(SICK_MAGENTA, 1.9), 4.6, 1.2, 0.45);
    effects.flash(mesh.position, hdr(PARASITE.flash, 1.4), 0.4, 2.2, 0.2);
  }
  record.rearing = rearing;

  // Pop into being: a quick overshoot, like something unclenching.
  const age = time - record.bornAt;
  const k = MathUtils.clamp(age / SPAWN_POP_SECONDS, 0, 1);
  const pop = 1 + 2.2 * (k - 1) ** 3 + 1.2 * (k - 1) ** 2; // back-out ease
  const emerge = record.kind === 'brood' ? 0.45 + 0.55 * ((mesh.userData.emerge as number | undefined) ?? 1) : 1;
  // A spore about to hit shrinks into its sting rather than filling the frame.
  const sting = record.kind === 'spore' ? MathUtils.clamp(viewerDistance(mesh) / 12, 0.06, 1) : 1;
  mesh.scale.setScalar(Math.max(0.001, pop * emerge * sting));

  // Glow: brighter while locked (it knows), white when struck, hot when about to strike.
  const locked = mesh.userData.locked === true;
  const struck = Math.max(0, (record.flashUntil - time) / 0.28);
  const lunge = (mesh.userData.lunge as number | undefined) ?? 0;
  const charge = (mesh.userData.charge as number | undefined) ?? 0;
  const denied = Math.max(0, 1 - (time - ((mesh.userData.deniedAt as number | undefined) ?? -10)) / 0.45);
  const biter = mesh.userData.biter === true ? 0.35 + 0.25 * Math.sin(time * 9) : 0;
  const gain = 1 + (locked ? 0.55 : 0) + lunge * 1.8 + charge * 1.3 + biter + struck * 1.6;
  for (const part of rig.glow) {
    part.material.color.copy(part.base).multiplyScalar(gain);
    if (struck > 0 || lunge > 0.01) part.material.color.lerp(flashColor.copy(PARASITE.flash).multiplyScalar(2.4), Math.min(1, struck + lunge * 0.6));
    if (denied > 0) part.material.color.lerp(scratchColor.copy(SICK_MAGENTA).multiplyScalar(2.2), denied);
  }
  for (const body of rig.bodies) {
    body.emissive.copy(PARASITE.flash).multiplyScalar(struck * 0.9 + lunge * 0.25 + (locked ? 0.07 : 0));
  }
}

function updateLockMarks(dt: number, camera: PerspectiveCamera) {
  // Release markers whose target is gone or unlocked.
  for (const mark of lockMarks) {
    if (!mark.owner) continue;
    if (mark.owner.mesh.userData.locked !== true || mark.owner.mesh.parent === null) {
      mark.owner = null;
      mark.group.visible = false;
    }
  }
  for (const record of enemyRecords.values()) {
    if (record.mesh.userData.locked !== true) continue;
    let mark = lockMarks.find((candidate) => candidate.owner === record);
    if (!mark) {
      mark = lockMarks.find((candidate) => candidate.owner === null);
      if (!mark) continue;
      mark.owner = record;
      mark.age = 0;
    }
    mark.age += dt;
    const rig = record.mesh.userData.rig as ParasiteRig | undefined;
    const radius = record.mesh.userData.isLetter ? 1.75 : (rig?.radius ?? 1.6) * 1.05;
    const snap = 1 + 1.3 * Math.max(0, 1 - mark.age / 0.16) ** 2;
    mark.group.visible = true;
    mark.group.position.copy(record.mesh.position);
    mark.group.quaternion.copy(camera.quaternion);
    mark.group.rotateZ(mark.age * 1.4);
    mark.group.scale.setScalar(radius * snap);
    const lockCount = (record.mesh.userData.lockCount as number | undefined) ?? 1;
    // Close targets get a calmer marker: it is already large on screen.
    const range = MathUtils.clamp(record.mesh.position.distanceTo(camera.position) / 22, 0.45, 1);
    mark.material.color.copy(colorForLockCount(lockCount, LOCK_GRADIENT)).multiplyScalar((1.15 + Math.max(0, 1 - mark.age / 0.2) * 1.1) * range);
  }
}

export function updateVisuals(dt: number, context: VisualContext) {
  const { camera, elapsed, running } = context;
  elapsedNow = elapsed;
  runActive = running;
  if (!environment || !effects || !bossRig || !story) return;
  worldClock.t += dt;

  // Musical clock: follow the transport's beat events when they are arriving,
  // otherwise fall back to the run clock (headless tools have no audio).
  const sinceBeat = elapsed - beatBaseAt;
  const beatClock = sinceBeat < 1.5
    ? beatBase + sinceBeat / BEAT_SECONDS
    : (running ? runTimeNow : elapsed) / BEAT_SECONDS;
  const beatPulse = Math.exp(-(beatClock % 1) * 4.5);
  const barPulse = Math.exp(-((beatClock / 4) % 1) * 3.2);

  const state = story.state;
  const freed = cleansedAt >= 0;
  const lost = lostAt >= 0;
  const sinceFreed = freed ? elapsed - cleansedAt : 0;
  const sinceLost = lost ? elapsed - lostAt : 0;

  // How alive it looks eases after how alive it is.
  const vitalityTarget = freed ? 1 : lost ? 0.1 : running ? state.vitality : 0.34;
  vitalityShown += (vitalityTarget - vitalityShown) * Math.min(1, dt * (freed ? 1.2 : 2.5));
  volleyGlow = Math.max(0, volleyGlow - dt * 1.5);

  const section = sampleHaze(running ? runTimeNow : 0);
  let strandHaze = section.haze;
  let thicken = section.thicken;
  let bellHaze = section.bellHaze;
  let cleanseFront = -100;
  let frontGain = 0;
  let waterGain = 0.9 + vitalityShown * 0.14;
  let bellInfection = 1;
  let drift = 0;
  let bossMode: BossMode = 'dug-in';
  let tear = 0;

  if (freed) {
    // The clean light runs out from the crown down every strand; the water
    // opens; the animal drifts on.
    const run = MathUtils.clamp(sinceFreed / CLEANSE_SECONDS, 0, 1);
    cleanseFront = -30 + CLEANSE_REACH * (1 - (1 - run) ** 2.2);
    frontGain = 1 - MathUtils.smoothstep(run, 0.8, 1);
    const open = MathUtils.smoothstep(sinceFreed, 0.2, 3.2);
    strandHaze = MathUtils.lerp(strandHaze, RELEASE_HAZE, open);
    thicken = MathUtils.lerp(thicken, RELEASE_THICKEN, open);
    bellHaze = MathUtils.lerp(bellHaze, RELEASE_BELL_HAZE, open);
    waterGain = MathUtils.lerp(waterGain, 1.16, open);
    bellInfection = 1 - MathUtils.smoothstep(sinceFreed, 0.1, 1.6);
    drift = 30 * MathUtils.smoothstep(sinceFreed, 1.5, 16);
    tear = MathUtils.clamp(sinceFreed / TEAR_SECONDS, 0, 1);
    bossMode = tear >= 1 ? 'gone' : 'tearing';
    if (tear < 1 && Math.random() < dt * 22) {
      // It sheds as it falls.
      const at = bossRig.group.position.clone().add(animalOffset).add(new Vector3(tear * 5, -tear * tear * 26, 3 + tear * 10));
      effects.chunks(at, BRUISE, 2, 5, 0.45, 1.6);
      effects.burst({ position: at, color: hdr(SICK_VIOLET, 1.1), count: 2, speed: 3, size: 0.18, life: 0.8, rise: -1 });
    }
  } else if (lost) {
    // It kept the crown. The view opens anyway, on an animal still sick.
    const open = MathUtils.smoothstep(sinceLost, 0.3, 3);
    strandHaze = MathUtils.lerp(strandHaze, 0.0019, open);
    thicken = MathUtils.lerp(thicken, RELEASE_THICKEN * 0.8, open);
    bellHaze = MathUtils.lerp(bellHaze, 0.0011, open);
    waterGain = MathUtils.lerp(waterGain, 0.74, open);
    bossMode = 'holding';
  }
  animalOffset.copy(SWIM).multiplyScalar(drift);

  environment.update({
    cameraPosition: camera.position,
    clock: worldClock.t,
    beatClock,
    vitality: vitalityShown,
    infection: lost ? 1 : 1 - 0.3 * MathUtils.smoothstep(vitalityShown, 0.2, 0.9),
    cleanseFront,
    frontGain,
    pulseGain: (0.35 + vitalityShown * 0.75 + volleyGlow * 0.8) * (lost ? 0.3 : 1) * (freed ? 1.35 : 1),
    strandHaze,
    bellHaze,
    bellPulse: barPulse * (freed ? 1 : 0.35 + vitalityShown * 0.6),
    bellInfection,
    thicken,
    waterGain,
    drift,
  });

  // Parasites and letters.
  viewerPosition.copy(camera.position);
  tetherScratch.length = 0;
  staleScratch.length = 0;
  for (const record of enemyRecords.values()) {
    const mesh = record.mesh;
    if (mesh.parent === null) {
      // Cleared without an event (run restart): drop the record once it is stale.
      if (elapsed - record.bornAt > 1) staleScratch.push(record);
      continue;
    }
    if (mesh.userData.isLetter) {
      const denied = Math.max(0, 1 - (elapsed - ((mesh.userData.deniedAt as number | undefined) ?? -10)) / 0.5);
      styleLetter(mesh.userData.letterGroup as Group, { locked: mesh.userData.locked === true, denied, pulse: beatPulse, time: elapsed });
      continue;
    }
    styleParasite(record, elapsed);
    if (record.kind === 'brood') {
      const ring = (mesh.userData.wave as number | undefined) ?? 0;
      tetherScratch.push({ ring, index: segmentFor(ring, (mesh.userData.index as number | undefined) ?? 0), position: mesh.position });
    }
  }
  if (staleScratch.length > 0) {
    for (const [id, record] of [...enemyRecords.entries()]) if (staleScratch.includes(record)) enemyRecords.delete(id);
  }
  updateLockMarks(dt, camera);

  // Shots trail sunlight.
  for (const [id, projectile] of projectileRecords.entries()) {
    if (projectile.parent === null) {
      projectileRecords.delete(id);
      continue;
    }
    if (!projectile.visible) continue;
    effects.burst({ position: projectile.position, color: hdr(PLAYER_GOLD, 0.9), count: 1, speed: 0.6, size: 0.13, life: 0.26 });
  }

  // The parent and its lattice. The debug scenario can skip segment events,
  // so the rig is also reconciled against the story's ring counts.
  for (let ring = 0; ring < state.ringSegments.length; ring += 1) {
    if (state.ringSegments[ring] === 0 && !lost) bossRig.setRing(ring, 0);
  }
  if (state.bare && !bareShown) {
    bareShown = true;
    effects.ring(PARENT_POSITION.clone().add(new Vector3(0, 0, 4)), hdr(SICK_MAGENTA, 1.7), 1, 8, 0.6);
  }
  // Solid and fogged, it would read as a flat blot from the far end of the
  // trail: it is only drawn once the crown is close, or the water has opened.
  bossRig.group.visible = freed || lost || camera.position.distanceTo(PARENT_POSITION) < 135;
  bossRig.update({
    time: elapsed,
    dt,
    camera,
    mode: bossMode,
    tear,
    convulse: state.pumpIn < PUMP_TELEGRAPH && state.pumpIn >= 0 ? 1 - state.pumpIn / PUMP_TELEGRAPH : 0,
    flinch: Math.max(0, Math.min(1, (flinchUntil - elapsed) / 0.5)),
    bare: state.bare && !lost,
    beat: beatPulse,
    tethers: tetherScratch,
  });

  effects.update(dt, camera, animalOffset);
  updateReticle(dt);

  // Screen grade.
  murkUniform.value = MathUtils.clamp(1.1 - vitalityShown * 0.9, 0, 1);
  flashUniform.value = Math.max(0, flashUniform.value - dt * (freed && sinceFreed < 1.2 ? 0.9 : 2.2));
  sickUniform.value = Math.max(lost ? 0.22 : 0, sickUniform.value - dt * 1.6);

  // Outside a run nothing else drives the camera rig, so let its kicks settle.
  if (!running) feel?.update(dt, { shake: SHAKE });
}

// ---- camera ---------------------------------------------------------------------------------

const edgeLook = new Quaternion();
const lookMatrix = new Matrix4();
const framing = new Vector3();
const tangentA = new Vector3();
const tangentB = new Vector3();

/** Where the pull-back ends: far enough out along +Z that the whole animal is in frame. */
function finaleFraming(camera: PerspectiveCamera, out: Vector3) {
  // The animal's profile, bell to strand tips, in the XY plane.
  // (Measured with the drift it has made by the end of the run.)
  const centreX = 150;
  const centreY = -58;
  const halfWidth = 290;
  const halfHeight = 195;
  const tanHalf = Math.tan(MathUtils.degToRad(62 / 2));
  const distance = Math.max(halfWidth / (tanHalf * Math.max(0.5, camera.aspect)), halfHeight / tanHalf) * 1.07;
  return out.set(centreX, centreY, distance);
}

export type CameraEffectsContext = {
  camera: PerspectiveCamera;
  curve: CatmullRomCurve3;
  runTime: number;
  runProgress: number;
  dt: number;
};

export function updateCameraEffects({ camera, curve, runTime, runProgress, dt }: CameraEffectsContext) {
  runTimeNow = runTime;
  const state = story?.state;

  // Bank into the rail's turns: this is a thing that swims.
  curve.getTangentAt(MathUtils.clamp(runProgress, 0, 1), tangentA);
  curve.getTangentAt(MathUtils.clamp(runProgress + 0.012, 0, 1), tangentB);
  const turn = tangentA.x * tangentB.z - tangentA.z * tangentB.x; // −(A × B).y
  const speed = railSpeedAt(runTime);
  const bankTarget = MathUtils.clamp(-turn * 2.6 * Math.min(1.5, speed / 13), -0.34, 0.34);
  bankRoll += (bankTarget - bankRoll) * Math.min(1, dt * 2.4);

  // The ending: pull back, and back, and back.
  const endingAt = state?.cleansedAt ?? state?.lostAt ?? null;
  let finale = 0;
  if (endingAt !== null && endingAt !== undefined) {
    if (!finaleCaptured) {
      finaleCaptured = true;
      finaleOrigin.copy(camera.position);
    }
    const freed = state?.cleansedAt !== null;
    const hold = freed ? 0.75 : 0.35; // a breath on the tear before the camera lets go
    const span = Math.max(2.5, STRANDLINE_DURATION - endingAt - hold);
    const t = MathUtils.clamp((runTime - endingAt - hold) / span, 0, 1);
    // Leaves quickly, then keeps going, slower and slower, right to the last frame.
    const eased = (1 - (1 - t) ** 2.6) * MathUtils.smoothstep(t, 0, 0.14);
    finaleFraming(camera, framing);
    if (!freed) framing.lerpVectors(finaleOrigin, framing, 0.66);
    camera.position.lerpVectors(finaleOrigin, framing, eased);
    finale = MathUtils.smoothstep(runTime - endingAt, 0, 1.4);
    // Turn to look straight down −Z (where the run leaves the camera when it
    // ends), keeping whatever edge-look the player's pointer is asking for.
    const u = MathUtils.clamp(runProgress, 0, 1);
    lookMatrix.lookAt(curve.getPointAt(u, tangentA), curve.getPointAt(MathUtils.clamp(u + 0.025, 0, 1), tangentB), camera.up);
    edgeLook.setFromRotationMatrix(lookMatrix).invert().multiply(camera.quaternion);
    camera.quaternion.slerp(edgeLook, finale);
    // A slow lateral float so the last seconds are not a locked-off frame.
    camera.position.x += Math.sin(runTime * 0.35) * 2.4 * eased;
    camera.position.y += Math.cos(runTime * 0.28) * 1.6 * eased;
  }

  // Never quite still: the slow float of something hanging in water.
  if (finale < 1) {
    const float = 1 - finale;
    camera.translateX(Math.sin(runTime * 0.61) * 0.32 * float);
    camera.translateY(Math.sin(runTime * 0.47 + 0.8) * 0.24 * float);
  }
  const sway = Math.sin(runTime * 0.53) * 0.012 + Math.sin(runTime * 0.31 + 1.3) * 0.009;
  camera.rotateZ((bankRoll + sway) * (1 - finale));

  // Field of view breathes with speed: wide in the surges, tight at the crown.
  const fovTarget = MathUtils.clamp((speed - 12) * 0.42, -3, 6) * (1 - finale);
  speedFov += (fovTarget - speedFov) * Math.min(1, dt * 1.6);
  feel?.setFovOffset(speedFov);
  feel?.update(dt, { shake: SHAKE });
}

