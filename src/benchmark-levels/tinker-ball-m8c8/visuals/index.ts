import {
  CatmullRomCurve3,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Group,
  IcosahedronGeometry,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PerspectiveCamera,
  Quaternion,
  RingGeometry,
  Scene,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from 'three';
import type { EventBus } from '../../../events';
import type { CameraFeelRig } from '../../../engine/camera-feel';
import { sampleRailFrame } from '../../../engine/rail';
import {
  createPendingVisualRecords,
  createTransientEffectPool,
} from '../../../engine/visual-kit';
import { SPILL_CENTER } from '../gameplay';
import { TINKER_MARKERS } from '../timing';
import {
  animateGlueEnemy,
  createGlueEnemyMesh,
  disposeGlueEnemyMaterials,
  flashGlueEnemyHit,
  setGlueEnemyDenied,
  setGlueEnemyLocked,
  type EnemyVisualHandles,
  type TinkerEnemyKind,
} from './enemies';
import { createEnvironment, type TinkerEnvironment } from './environment';
import {
  createLetterMesh,
  setLetterDenied,
  setLetterLocked,
  updateLetterDeny,
} from './letters';
import {
  CORAL_RED,
  CREAM_WHITE,
  DENY_CRIMSON,
  GLUE_AMBER,
  GLUE_RING,
  GLUE_TAR,
  LAMP_BRASS,
  LOCK_GOLD,
  LOCK_MINT,
  SKY_TEAL,
  SUN_YELLOW,
  hdr,
  sharedStandardMaterial,
} from './palette';
import { glueSplatterUniform, rescueFlashUniform } from './post-fx';
import type { SupplyKind } from './supplies';
import { createTinkerBallSystem, type TinkerBallSystem } from './tinker-ball';

type TrackedTarget = {
  mesh: Group;
  kind: string;
  age: number;
};

type RingBurst = {
  mesh: Mesh;
  mat: MeshBasicMaterial;
  age: number;
  life: number;
  startScale: number;
  endScale: number;
};

type GlueShard = {
  mesh: Mesh;
  mat: MeshBasicMaterial;
  vel: Vector3;
  age: number;
  life: number;
};

// Shared geometries for projectiles, reticle, and transient bursts (zero leak)
const projHeadGeo = new ConeGeometry(0.18, 0.72, 8);
projHeadGeo.rotateX(Math.PI / 2);
const projTailGeo = new CylinderGeometry(0.05, 0.02, 0.95, 6);
projTailGeo.rotateX(Math.PI / 2);
const projBeadGeo = new SphereGeometry(0.22, 8, 6);

const reticleOuterGeo = new TorusGeometry(1.16, 0.042, 8, 32);
const reticleInnerGeo = new TorusGeometry(0.46, 0.032, 8, 24);
const reticleTickGeo = new CylinderGeometry(0.028, 0.028, 0.34, 6);
const reticlePipGeo = new SphereGeometry(0.085, 8, 6);

const burstRingGeo = new RingGeometry(0.65, 0.95, 22);
const glueShardGeo = new IcosahedronGeometry(0.22, 0);

const MAX_SHARDS = 72;
const MAX_RINGS = 32;

export type TinkerVisualRuntime = {
  environment: TinkerEnvironment;
  ball: TinkerBallSystem;
  createEnemyMesh(kind: string, letter?: string): Object3D;
  setEnemyLocked(mesh: Object3D, locked: boolean, lockCount?: number): void;
  setEnemyDenied(mesh: Object3D): void;
  createProjectileMesh(): Object3D;
  createReticle(): Object3D;
  setReticleActive(reticle: Object3D, active: boolean, lockCount: number): void;
  updateCameraEffects(params: {
    camera: PerspectiveCamera;
    curve: CatmullRomCurve3;
    runTime: number;
    runProgress: number;
    dt: number;
    feel: CameraFeelRig;
  }): void;
  update(params: {
    dt: number;
    elapsed: number;
    camera: PerspectiveCamera;
    curve: CatmullRomCurve3;
    running: boolean;
    runTime: number;
    runProgress: number;
    spillCleanProgress: number;
    onPickup?: (kind: SupplyKind, count: number) => void;
  }): void;
  dispose(): void;
};

export function createTinkerVisualRuntime(
  scene: Scene,
  bus: EventBus,
  feel: CameraFeelRig,
  callbacks: {
    onRescuePieces?: (count: number) => void;
  } = {},
): TinkerVisualRuntime {
  const environment = createEnvironment(scene);
  const ball = createTinkerBallSystem(scene);
  const effectsRoot = new Group();
  effectsRoot.userData.raildIgnoreOcclusion = true;
  scene.add(effectsRoot);

  let latestCurve: CatmullRomCurve3 | null = null;
  let latestRunProgress = 0;
  let beatPulse = 0;
  let bossLookWeight = 0;

  // Pending mesh -> enemyId association via shared visual-kit helper
  const targets = createPendingVisualRecords<
    { mesh: Group; kind: string },
    TrackedTarget
  >({
    createRecord: (pending) => ({
      mesh: pending.mesh,
      kind: pending.kind,
      age: 0,
    }),
    disposeRecord: (record) => {
      disposeGlueEnemyMaterials(record.mesh);
    },
  });

  // Ring bursts (spawn, lock, hit, kill, reject, miss)
  const rings = createTransientEffectPool<RingBurst, Scene>({
    update(effect, progress) {
      const s = MathUtils.lerp(effect.startScale, effect.endScale, 1 - (1 - progress) * (1 - progress));
      effect.mesh.scale.setScalar(s);
      effect.mat.opacity = (1 - progress) * 0.85;
    },
    dispose(effect) {
      effect.mesh.removeFromParent();
      effect.mat.dispose();
    },
  });

  // Glue-snap shards (black tar droplets & bright golden rescue sparks)
  const shards = createTransientEffectPool<GlueShard, Scene>({
    update(effect, progress, dt) {
      effect.vel.y -= 18 * dt;
      effect.mesh.position.addScaledVector(effect.vel, dt);
      effect.mesh.rotation.x += dt * 7;
      effect.mesh.rotation.y += dt * 5;
      const sc = Math.max(0.01, 1 - progress);
      effect.mesh.scale.setScalar(sc);
      effect.mat.opacity = 1 - progress;
    },
    dispose(effect) {
      effect.mesh.removeFromParent();
      effect.mat.dispose();
    },
  });

  function spawnRing(pos: Vector3, color: Color, startScale: number, endScale: number, life: number, faceCam?: PerspectiveCamera) {
    if (rings.size >= MAX_RINGS) return;
    const mat = new MeshBasicMaterial({
      color: color.clone(),
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    const mesh = new Mesh(burstRingGeo, mat);
    mesh.position.copy(pos);
    mesh.userData.raildIgnoreOcclusion = true;
    if (faceCam) mesh.lookAt(faceCam.position);
    effectsRoot.add(mesh);
    rings.add({ mesh, mat, age: 0, life, startScale, endScale });
  }

  function spawnShards(pos: Vector3, color: Color, count: number, speed: number, life: number) {
    for (let i = 0; i < count; i += 1) {
      if (shards.size >= MAX_SHARDS) return;
      const mat = new MeshBasicMaterial({
        color: color.clone(),
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
      });
      const mesh = new Mesh(glueShardGeo, mat);
      mesh.position.copy(pos);
      mesh.userData.raildIgnoreOcclusion = true;
      const a = (i / Math.max(1, count)) * Math.PI * 2 + (i % 3) * 0.4;
      const elev = 0.25 + ((i * 37) % 100) / 100 * 0.95;
      const vel = new Vector3(
        Math.cos(a) * speed,
        elev * speed * 1.15,
        Math.sin(a) * speed,
      );
      effectsRoot.add(mesh);
      shards.add({ mesh, mat, vel, age: 0, life });
    }
  }

  let activeCamera: PerspectiveCamera | null = null;

  // ---- Wire all core gameplay events ----------------------------------------
  const unsubscribers: Array<() => void> = [];

  unsubscribers.push(
    bus.on('spawn', ({ enemyId, kind, worldPosition }) => {
      targets.claim(enemyId);
      if (kind !== 'letter') {
        const col = kind === 'spill-heart' ? GLUE_AMBER : kind === 'spill-core' ? GLUE_RING : SUN_YELLOW;
        spawnRing(worldPosition, col, 0.4, kind.startsWith('spill') ? 4.5 : 2.1, 0.36, activeCamera ?? undefined);
      }
    }),
  );

  unsubscribers.push(
    bus.on('lock', ({ worldPosition, lockCount }) => {
      const col = lockCount >= 6 ? LOCK_MINT : LOCK_GOLD;
      spawnRing(worldPosition, hdr(col, 1.3), 1.6, 0.55, 0.22, activeCamera ?? undefined);
      feel.kickFov(-0.45, { decay: 12 });
    }),
  );

  unsubscribers.push(
    bus.on('unlock', ({ worldPosition }) => {
      spawnRing(worldPosition, CREAM_WHITE, 0.9, 1.4, 0.18, activeCamera ?? undefined);
    }),
  );

  unsubscribers.push(
    bus.on('fire', ({ worldPosition, volleySize }) => {
      spawnRing(worldPosition, hdr(SUN_YELLOW, 1.25), 0.3, 1.1, 0.16, activeCamera ?? undefined);
      feel.kickFov(0.65 + volleySize * 0.28, { decay: 7.5 });
      if (volleySize >= 6) {
        rescueFlashUniform.value = Math.min(0.18, rescueFlashUniform.value + 0.08);
      }
    }),
  );

  unsubscribers.push(
    bus.on('hit', ({ enemyId, worldPosition, lethal }) => {
      const rec = targets.get(enemyId);
      if (rec && !rec.mesh.userData.isLetter) {
        flashGlueEnemyHit(rec.mesh);
      }
      spawnRing(worldPosition, hdr(LOCK_GOLD, 1.35), 0.45, 2.2, 0.22, activeCamera ?? undefined);
      spawnShards(worldPosition, GLUE_TAR, lethal ? 5 : 3, lethal ? 12 : 8, 0.38);
      if (!lethal) {
        feel.shake(0.18, { decay: 3.6 });
      }
    }),
  );

  unsubscribers.push(
    bus.on('stage', ({ enemyId, worldPosition }) => {
      // Boss shell or armored tower cracked -> shower rescued craft supplies!
      const rec = targets.get(enemyId);
      const handles = rec?.mesh.userData.enemyHandles as EnemyVisualHandles | undefined;
      spawnRing(worldPosition, hdr(GLUE_AMBER, 1.5), 0.7, 5.2, 0.42, activeCamera ?? undefined);
      spawnShards(worldPosition, GLUE_TAR, 7, 16, 0.52);
      spawnShards(worldPosition, hdr(LOCK_GOLD, 1.3), 5, 13, 0.44);
      rescueFlashUniform.value = Math.min(0.26, rescueFlashUniform.value + 0.14);
      feel.shake(0.45, { decay: 2.8 });
      feel.kickFov(2.2, { decay: 5.0 });

      if (handles && latestCurve) {
        const subset = handles.rescuePieces.slice(0, 5);
        const lateralHint = computeLateralHint(worldPosition, latestCurve, latestRunProgress);
        ball.scatterDebris(worldPosition, subset, handles.supplyScale, handles.colorSeed + 7, latestCurve, latestRunProgress, lateralHint);
        callbacks.onRescuePieces?.(subset.length);
      }
    }),
  );

  unsubscribers.push(
    bus.on('kill', ({ enemyId, worldPosition }) => {
      const rec = targets.get(enemyId);
      const handles = rec?.mesh.userData.enemyHandles as EnemyVisualHandles | undefined;
      const isBossHeart = handles?.kind === 'spill-heart';
      const isBossCore = handles?.kind === 'spill-core';

      // Explosive glue snap + celebratory warm rescue ring!
      const ringEnd = isBossHeart ? 11.5 : isBossCore ? 6.8 : 3.2;
      spawnRing(worldPosition, hdr(isBossHeart ? LOCK_MINT : LOCK_GOLD, 1.45), 0.5, ringEnd, isBossHeart ? 0.62 : 0.34, activeCamera ?? undefined);
      spawnShards(worldPosition, GLUE_TAR, isBossHeart ? 14 : isBossCore ? 9 : 5, isBossHeart ? 22 : 14, 0.48);
      spawnShards(worldPosition, hdr(SUN_YELLOW, 1.35), isBossHeart ? 12 : 4, isBossHeart ? 18 : 11, 0.44);

      if (handles && latestCurve) {
        // Break enemy's stolen body into individual craft-supply pieces on the floor!
        const pieces: SupplyKind[] = isBossHeart
          ? [...handles.rescuePieces, ...handles.rescuePieces]
          : handles.rescuePieces;
        const lateralHint = computeLateralHint(worldPosition, latestCurve, latestRunProgress);
        ball.scatterDebris(
          worldPosition,
          pieces,
          handles.supplyScale,
          handles.colorSeed,
          latestCurve,
          latestRunProgress,
          lateralHint,
        );
        callbacks.onRescuePieces?.(pieces.length);
      }

      if (isBossHeart) {
        rescueFlashUniform.value = 0.42;
        feel.shake(0.85, { decay: 1.9 });
        feel.kickFov(4.5, { decay: 2.8 });
      } else if (isBossCore) {
        rescueFlashUniform.value = Math.min(0.28, rescueFlashUniform.value + 0.16);
        feel.shake(0.52, { decay: 2.6 });
        feel.kickFov(2.4, { decay: 4.5 });
      } else {
        feel.shake(0.22, { decay: 3.4 });
        feel.kickFov(0.85, { decay: 6.5 });
      }

      targets.delete(enemyId, { dispose: true });
    }),
  );

  unsubscribers.push(
    bus.on('miss', ({ enemyId, worldPosition }) => {
      spawnRing(worldPosition, GLUE_TAR, 0.8, 1.8, 0.25, activeCamera ?? undefined);
      targets.delete(enemyId, { dispose: true });
    }),
  );

  unsubscribers.push(
    bus.on('reject', () => {
      feel.shake(0.32, { decay: 4.2 });
      if (activeCamera) {
        const ahead = activeCamera.position.clone().addScaledVector(activeCamera.getWorldDirection(new Vector3()), 12);
        spawnRing(ahead, hdr(DENY_CRIMSON, 1.4), 0.7, 3.0, 0.28, activeCamera);
      }
    }),
  );

  unsubscribers.push(
    bus.on('playerhit', () => {
      glueSplatterUniform.value = 0.75;
      feel.shake(0.68, { decay: 2.3 });
      feel.kickFov(-3.2, { decay: 4.8 });
    }),
  );

  unsubscribers.push(
    bus.on('bossphase', ({ phase }) => {
      if (phase === 'summoned') {
        feel.shake(0.38, { decay: 2.4 });
        feel.kickFov(2.4, { decay: 3.6 });
      } else if (phase === 'exposed') {
        rescueFlashUniform.value = Math.min(0.28, rescueFlashUniform.value + 0.16);
        feel.shake(0.42, { decay: 2.4 });
        feel.kickFov(3.0, { decay: 3.5 });
      } else if (phase === 'destroyed') {
        rescueFlashUniform.value = 0.45;
      }
    }),
  );

  unsubscribers.push(
    bus.on('beat', ({ isDownbeat }) => {
      beatPulse = isDownbeat ? 1.0 : 0.62;
    }),
  );

  unsubscribers.push(
    bus.on('runstart', () => {
      targets.clear({ dispose: true, pending: true });
      rings.clear(scene);
      shards.clear(scene);
      ball.reset();
      feel.restore();
      rescueFlashUniform.value = 0;
      glueSplatterUniform.value = 0;
      bossLookWeight = 0;
    }),
  );

  unsubscribers.push(
    bus.on('runend', () => {
      targets.clear({ dispose: true, pending: true });
      rings.clear(scene);
      shards.clear(scene);
      feel.restore();
      rescueFlashUniform.value = 0;
      glueSplatterUniform.value = 0;
    }),
  );

  function computeLateralHint(worldPos: Vector3, curve: CatmullRomCurve3, u: number) {
    const f = sampleRailFrame(curve, MathUtils.clamp(u + 0.015, 0, 1));
    const dx = worldPos.x - f.position.x;
    const dz = worldPos.z - f.position.z;
    return dx * f.right.x + dz * f.right.z;
  }

  // ---- Visual Factories -----------------------------------------------------
  function createEnemyMesh(kind: string, letter?: string): Object3D {
    const mesh = kind === 'letter'
      ? createLetterMesh(letter ?? 'A')
      : createGlueEnemyMesh(kind as TinkerEnemyKind);
    targets.enqueue({ mesh, kind });
    return mesh;
  }

  function setEnemyLocked(mesh: Object3D, locked: boolean, lockCount = 1) {
    if (mesh.userData.isLetter) setLetterLocked(mesh as Group, locked);
    else setGlueEnemyLocked(mesh as Group, locked, lockCount);
  }

  function setEnemyDenied(mesh: Object3D) {
    if (mesh.userData.isLetter) setLetterDenied(mesh as Group);
    else setGlueEnemyDenied(mesh as Group);
  }

  function createProjectileMesh(): Object3D {
    // Bright brass craft-pin dart with golden bead head — crisp against warm wood & dark glue!
    const group = new Group();
    const head = new Mesh(
      projHeadGeo,
      sharedStandardMaterial('proj-brass-head', {
        color: LOCK_GOLD,
        emissive: hdr(SUN_YELLOW, 0.8),
        roughness: 0.25,
        metalness: 0.5,
      }),
    );
    head.position.z = 0.28;
    const bead = new Mesh(
      projBeadGeo,
      sharedStandardMaterial('proj-coral-bead', {
        color: CORAL_RED,
        emissive: hdr(CORAL_RED, 0.6),
        roughness: 0.2,
      }),
    );
    bead.position.z = -0.1;
    const tail = new Mesh(
      projTailGeo,
      sharedStandardMaterial('proj-cream-tail', {
        color: CREAM_WHITE,
        emissive: hdr(SUN_YELLOW, 0.5),
        roughness: 0.4,
      }),
    );
    tail.position.z = -0.58;
    group.add(head, bead, tail);
    return group;
  }

  function createReticle(): Object3D {
    // Brass drafting-compass & sewing-button sight matching lockRadiusNdc (0.088 -> ~1.16 units)
    const root = new Group();
    const outerMat = new MeshBasicMaterial({ color: hdr(LAMP_BRASS, 1.35) });
    const innerMat = new MeshBasicMaterial({ color: CREAM_WHITE.clone() });
    const outer = new Mesh(reticleOuterGeo, outerMat);
    const inner = new Mesh(reticleInnerGeo, innerMat);

    const ticks = new Group();
    const tickMat = new MeshBasicMaterial({ color: CREAM_WHITE.clone() });
    for (let i = 0; i < 4; i += 1) {
      const a = (i / 4) * Math.PI * 2;
      const tick = new Mesh(reticleTickGeo, tickMat);
      tick.position.set(Math.cos(a) * 1.16, Math.sin(a) * 1.16, 0);
      tick.rotation.z = a + Math.PI / 2;
      ticks.add(tick);
    }

    const pips: Mesh[] = [];
    const pipMats: MeshBasicMaterial[] = [];
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
      const pMat = new MeshBasicMaterial({ color: SKY_TEAL.clone(), transparent: true, opacity: 0.3 });
      const pip = new Mesh(reticlePipGeo, pMat);
      pip.position.set(Math.cos(a) * 0.82, Math.sin(a) * 0.82, 0);
      root.add(pip);
      pips.push(pip);
      pipMats.push(pMat);
    }

    root.add(outer, inner, ticks);
    root.userData.reticleHandles = { outer, inner, ticks, outerMat, innerMat, tickMat, pips, pipMats, spin: 0 };
    return root;
  }

  function setReticleActive(reticle: Object3D, active: boolean, lockCount: number) {
    const h = reticle.userData.reticleHandles as
      | {
          outer: Mesh;
          inner: Mesh;
          ticks: Group;
          outerMat: MeshBasicMaterial;
          innerMat: MeshBasicMaterial;
          tickMat: MeshBasicMaterial;
          pips: Mesh[];
          pipMats: MeshBasicMaterial[];
          spin: number;
        }
      | undefined;
    if (!h) return;

    h.spin += 0.025 + lockCount * 0.018;
    h.ticks.rotation.z = h.spin;
    const scale = active ? 1.04 + lockCount * 0.025 : 0.96 + beatPulse * 0.03;
    reticle.scale.setScalar(scale);

    const hotColor = lockCount >= 6 ? LOCK_MINT : active ? LOCK_GOLD : LAMP_BRASS;
    h.outerMat.color.copy(hdr(hotColor, active ? 1.4 : 1.15));
    h.innerMat.color.copy(active ? hdr(LOCK_GOLD, 1.3) : CREAM_WHITE);

    for (let i = 0; i < h.pips.length; i += 1) {
      const lit = i < lockCount;
      h.pipMats[i].color.copy(lit ? hdr(lockCount >= 6 ? LOCK_MINT : LOCK_GOLD, 1.45) : SKY_TEAL);
      h.pipMats[i].opacity = lit ? 1.0 : 0.22;
      h.pips[i].scale.setScalar(lit ? 1.35 : 0.8);
    }
  }

  // ---- Scale-adaptive, debris-arcing, boss-orbiting camera rig --------------
  const tmpQuatA = new Quaternion();
  const tmpQuatB = new Quaternion();
  const tmpBossLookCam = new PerspectiveCamera();

  function updateCameraEffects({
    camera,
    curve,
    runTime,
    runProgress,
    dt,
    feel: rig,
  }: {
    camera: PerspectiveCamera;
    curve: CatmullRomCurve3;
    runTime: number;
    runProgress: number;
    dt: number;
    feel: CameraFeelRig;
  }) {
    activeCamera = camera;
    latestCurve = curve;
    latestRunProgress = runProgress;

    const frame = sampleRailFrame(curve, runProgress);
    const rightFlat = new Vector3(frame.right.x, 0, frame.right.z);
    if (rightFlat.lengthSq() > 0.0001) rightFlat.normalize();

    // 1. Follow the rolling Tinker Ball's lateral carve through fresh debris fields!
    camera.position.addScaledVector(rightFlat, ball.lateralOffset * 0.58);

    // 2. Gentle downward look pitch so the rolling ball rides cleanly in lower-center foreground
    // while tabletop scratches, craft supplies, and enemies fill the whole screen!
    camera.rotateX(-0.075);

    // 3. Bank smoothly into debris carves!
    const bankRoll = MathUtils.clamp(-ball.lateralVelocity * 0.011, -0.075, 0.075);
    camera.rotateZ(bankRoll);

    // 4. During Boss Orbit around the Central Glue Spill, bias camera gaze ~58%
    // toward the Central Glue Spill so it stays boldly framed ahead across sweeping turns!
    const inBossOrbit = runTime >= TINKER_MARKERS.bossEntrance && runTime < TINKER_MARKERS.spillSmash - 0.5;
    const targetBossWeight = inBossOrbit ? 0.58 : 0;
    bossLookWeight += (targetBossWeight - bossLookWeight) * Math.min(1, dt * 2.2);

    if (bossLookWeight > 0.005) {
      tmpQuatA.copy(camera.quaternion);
      tmpBossLookCam.position.copy(camera.position);
      tmpBossLookCam.up.set(0, 1, 0);
      tmpBossLookCam.lookAt(SPILL_CENTER.x, 5.8, SPILL_CENTER.z);
      tmpQuatB.copy(tmpBossLookCam.quaternion);
      camera.quaternion.copy(tmpQuatA).slerp(tmpQuatB, bossLookWeight);
    }

    // 5. Subtle FOV growth feeling as the ball grows to melon scale + plunge rush
    const scaleFov = MathUtils.clamp((ball.currentRadius - 0.58) * 2.2, 0, 5.5);
    const plungeFov = runTime >= TINKER_MARKERS.spillSmash - 0.6 && runTime <= TINKER_MARKERS.spotlessCoast + 0.5 ? 4.5 : 0;
    rig.setFovOffset(scaleFov + plungeFov, { response: 5 });
    rig.update(dt);
  }

  function update({
    dt,
    elapsed,
    camera,
    curve,
    running,
    runTime,
    runProgress,
    spillCleanProgress,
    onPickup,
  }: {
    dt: number;
    elapsed: number;
    camera: PerspectiveCamera;
    curve: CatmullRomCurve3;
    running: boolean;
    runTime: number;
    runProgress: number;
    spillCleanProgress: number;
    onPickup?: (kind: SupplyKind, count: number) => void;
  }) {
    activeCamera = camera;
    latestCurve = curve;
    latestRunProgress = runProgress;

    const safeDt = Math.min(dt, 0.05);
    beatPulse = Math.max(0, beatPulse - safeDt * 3.4);
    rescueFlashUniform.value = Math.max(0, rescueFlashUniform.value - safeDt * 1.45);
    glueSplatterUniform.value = Math.max(0, glueSplatterUniform.value - safeDt * 1.8);

    environment.update(safeDt, elapsed, beatPulse, spillCleanProgress);
    ball.update(safeDt, elapsed, running, runTime, runProgress, curve, onPickup);

    // Animate all active enemies & letters
    for (const rec of targets.values()) {
      rec.age += safeDt;
      if (rec.mesh.userData.isLetter) {
        updateLetterDeny(rec.mesh, safeDt);
      } else {
        animateGlueEnemy(rec.mesh, rec.age, safeDt, beatPulse);
      }
    }

    rings.update(safeDt, scene);
    shards.update(safeDt, scene);
  }

  function dispose() {
    for (const unsub of unsubscribers) unsub();
    targets.clear({ dispose: true, pending: true });
    rings.clear(scene);
    shards.clear(scene);
    ball.dispose();
    environment.dispose();
    effectsRoot.removeFromParent();
    rescueFlashUniform.value = 0;
    glueSplatterUniform.value = 0;
  }

  return {
    environment,
    ball,
    createEnemyMesh,
    setEnemyLocked,
    setEnemyDenied,
    createProjectileMesh,
    createReticle,
    setReticleActive,
    updateCameraEffects,
    update,
    dispose,
  };
}
