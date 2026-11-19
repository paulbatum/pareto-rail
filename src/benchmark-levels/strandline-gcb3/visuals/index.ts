import {
  Color,
  DoubleSide,
  Group,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  OctahedronGeometry,
  RingGeometry,
  Scene,
  SphereGeometry,
  Vector3,
  type Object3D,
  type PerspectiveCamera,
} from 'three';
import type { CatmullRomCurve3 } from 'three';
import type { CameraFeelRig } from '../../../engine/camera-feel';
import { sampleRailFrame } from '../../../engine/rail';
import {
  createAdditiveBasicMaterial,
  createAdornmentSlot,
  createPendingVisualRecords,
  createTransientEffectPool,
  disposeObject3D,
} from '../../../engine/visual-kit';
import type { EventBus } from '../../../events';
import { STRANDLINE_BARS, STRANDLINE_TIME } from '../timing';
import type { StrandlineRunState } from '../state';
import { animateParasiteMesh, createLockHalo, createParasiteMesh } from './enemies';
import {
  animateLetterMesh,
  createStrandlineLetterMesh,
  createStrandlineProjectileMesh,
  createStrandlineReticle,
  setStrandlineLetterState,
  triggerLetterDenied,
  updateStrandlineReticle,
} from './glyphs';
import { createStrandlineEnvironment, type JellyfishEnvironment } from './jellyfish';
import { causticUniform, healFlashUniform, stingFlashUniform } from './post-fx';

type TrackedTarget = {
  id: number;
  kind: string;
  mesh: Object3D;
  lockHalo: Group | null;
};

type RingEffect = {
  kind: 'ring';
  mesh: Mesh;
  mat: MeshBasicMaterial;
  startScale: number;
  endScale: number;
  startOpacity: number;
  age: number;
  life: number;
};

type BurstParticle = {
  mesh: Mesh;
  velocity: Vector3;
  spin: number;
};

type BurstEffect = {
  kind: 'burst';
  group: Group;
  particles: BurstParticle[];
  mat: MeshBasicMaterial;
  startOpacity: number;
  age: number;
  life: number;
};

type StrandlineEffect = RingEffect | BurstEffect;

const EFFECT_RING_GEO = new RingGeometry(0.68, 0.94, 24);
const EFFECT_SHARD_GEO = new OctahedronGeometry(0.24, 0);
const EFFECT_MOTE_GEO = new SphereGeometry(0.18, 6, 5);

const WIDE_SWING_START = STRANDLINE_TIME.bar(STRANDLINE_BARS.wideSwing);
const DIVE_BACK_START = STRANDLINE_TIME.bar(STRANDLINE_BARS.diveBack);
const CROWN_BOSS_START = STRANDLINE_TIME.bar(STRANDLINE_BARS.crownBoss);

export type StrandlineVisualController = {
  createEnemyMesh(kind: string, letter?: string): Object3D;
  setEnemyLocked(mesh: Object3D, locked: boolean, lockCount?: number): void;
  setEnemyDenied(mesh: Object3D): void;
  createProjectileMesh(): Object3D;
  createReticle(): Object3D;
  setReticleActive(reticle: Object3D, active: boolean, lockCount: number): void;
  triggerWebbingDieback(tierRemoved: number, remaining: number, position: Vector3): void;
  updateAttractCamera(context: { camera: PerspectiveCamera; curve: CatmullRomCurve3; modeTime: number; dt: number }): void;
  updateCameraEffects(context: { camera: PerspectiveCamera; curve: CatmullRomCurve3; runTime: number; runProgress: number; dt: number }): void;
  update(dt: number, elapsed: number, runTime: number, runProgress: number, running: boolean): void;
  dispose(): void;
};

export function createStrandlineVisuals(
  scene: Scene,
  bus: EventBus,
  state: StrandlineRunState,
  cameraFeel: CameraFeelRig,
): StrandlineVisualController {
  const env: JellyfishEnvironment = createStrandlineEnvironment(scene);

  let beatPulse = 0;
  let healFlash = 0;
  let stingFlash = 0;
  let smoothedBank = 0;
  let pullbackStartPos: Vector3 | null = null;
  let pullbackStartLook: Vector3 | null = null;
  const latestCameraPos = new Vector3();

  const targets = createPendingVisualRecords<
    { kind: string; mesh: Object3D },
    TrackedTarget,
    [id: number]
  >({
    createRecord: (pending, id) => ({
      id,
      kind: pending.kind,
      mesh: pending.mesh,
      lockHalo: null,
    }),
  });

  const lockHaloSlot = createAdornmentSlot<TrackedTarget, Group>({
    get: (record) => record.lockHalo,
    set: (record, adornment) => {
      record.lockHalo = adornment;
    },
    disposeAdornment(adornment) {
      // Shared geometries live in enemies.ts; dispose only the per-instance materials.
      adornment.traverse((child) => {
        const mesh = child as Mesh;
        if (mesh.material) {
          if (Array.isArray(mesh.material)) mesh.material.forEach((m) => m.dispose());
          else mesh.material.dispose();
        }
      });
    },
  });

  const effects = createTransientEffectPool<StrandlineEffect, { cameraPos: Vector3 }>({
    update(effect, progress, dt, { cameraPos }) {
      const easeOut = 1 - (1 - progress) * (1 - progress);
      if (effect.kind === 'ring') {
        effect.mesh.scale.setScalar(MathUtils.lerp(effect.startScale, effect.endScale, easeOut));
        effect.mat.opacity = effect.startOpacity * (1 - progress);
        effect.mesh.lookAt(cameraPos);
      } else {
        effect.mat.opacity = effect.startOpacity * (1 - progress);
        for (const p of effect.particles) {
          p.mesh.position.addScaledVector(p.velocity, dt);
          p.velocity.multiplyScalar(Math.max(0, 1 - dt * 2.4));
          p.mesh.rotation.x += dt * p.spin;
          p.mesh.rotation.y += dt * p.spin * 0.8;
          p.mesh.scale.setScalar(Math.max(0.05, 1 - progress * 0.78));
        }
      }
    },
    dispose(effect) {
      if (effect.kind === 'ring') {
        effect.mesh.removeFromParent();
        effect.mat.dispose();
      } else {
        effect.group.removeFromParent();
        effect.mat.dispose();
      }
    },
  });

  function spawnRing(
    position: Vector3,
    color: number,
    startScale: number,
    endScale: number,
    life: number,
    opacity = 0.85,
  ) {
    const mat = createAdditiveBasicMaterial({ color, opacity, side: DoubleSide });
    const mesh = new Mesh(EFFECT_RING_GEO, mat);
    mesh.userData.raildIgnoreOcclusion = true;
    mesh.position.copy(position);
    mesh.scale.setScalar(startScale);
    mesh.lookAt(latestCameraPos);
    scene.add(mesh);
    effects.add({ kind: 'ring', mesh, mat, startScale, endScale, startOpacity: opacity, age: 0, life });
  }

  function spawnBurst(
    position: Vector3,
    color: number,
    count: number,
    speed: number,
    life: number,
    motes = false,
  ) {
    const group = new Group();
    group.userData.raildIgnoreOcclusion = true;
    group.position.copy(position);
    const mat = createAdditiveBasicMaterial({ color, opacity: 0.92 });
    const geo = motes ? EFFECT_MOTE_GEO : EFFECT_SHARD_GEO;
    const particles: BurstParticle[] = [];

    for (let i = 0; i < count; i += 1) {
      const m = new Mesh(geo, mat);
      const theta = (i / count) * Math.PI * 2 + (i % 3) * 0.4;
      const elev = ((i % 5) - 2) * 0.36;
      const v = new Vector3(
        Math.cos(theta) * Math.cos(elev),
        Math.sin(elev) + 0.12,
        Math.sin(theta) * Math.cos(elev),
      )
        .normalize()
        .multiplyScalar(speed * (0.65 + (i % 4) * 0.2));
      group.add(m);
      particles.push({ mesh: m, velocity: v, spin: 3 + (i % 5) * 1.4 });
    }
    scene.add(group);
    effects.add({ kind: 'burst', group, particles, mat, startOpacity: 0.92, age: 0, life });
  }

  function triggerWebbingDieback(_tierRemoved: number, _remaining: number, position: Vector3) {
    // Violet webbing snaps apart and blooms emerald-gold!
    spawnRing(position, 0xc844ff, 2.2, 16.5, 0.72, 0.88);
    spawnRing(position, 0x72ffb8, 1.4, 19.0, 0.95, 0.92);
    spawnBurst(position, 0xd85cff, 16, 14, 0.75, false);
    spawnBurst(position, 0xc6ff74, 14, 11, 1.1, true);
    healFlash = Math.min(1, healFlash + 0.52);
    cameraFeel.kickFov(2.4, { decay: 3.4 });
    cameraFeel.shake(0.32, { decay: 2.8 });
  }

  // ---- Gameplay event choreography ----------------------------------------

  const unsubs = [
    bus.on('runstart', () => {
      beatPulse = 0;
      healFlash = 0;
      stingFlash = 0;
      smoothedBank = 0;
      pullbackStartPos = null;
      pullbackStartLook = null;
      lockHaloSlot.clear(targets.values());
      targets.clear({ pending: true });
      effects.clear({ cameraPos: latestCameraPos });
      cameraFeel.restore();
    }),

    bus.on('beat', ({ isDownbeat }) => {
      beatPulse = isDownbeat ? 1.0 : 0.48;
    }),

    bus.on('spawn', ({ enemyId, kind, worldPosition }) => {
      targets.claim(enemyId, enemyId);
      if (kind === 'letter') {
        spawnRing(worldPosition, 0x58ffd2, 0.4, 2.2, 0.45, 0.55);
      } else if (kind === 'parent-core') {
        spawnRing(worldPosition, 0xb838ff, 1.8, 16.0, 1.0, 0.85);
      } else if (kind !== 'spore') {
        spawnRing(worldPosition, 0xb63aff, 0.4, 2.8, 0.38, 0.62);
      }
    }),

    bus.on('lock', ({ enemyId, lockCount, worldPosition }) => {
      const rec = targets.get(enemyId);
      if (rec && !rec.lockHalo) {
        const scale = (rec.mesh.userData.haloScale as number | undefined) ?? 1;
        lockHaloSlot.attach(rec, createLockHalo(scale), rec.mesh);
      }
      spawnRing(worldPosition, lockCount >= 6 ? 0xffe864 : 0x6cffc4, 1.8, 0.45, 0.24, 0.75);
    }),

    bus.on('unlock', ({ enemyId, worldPosition }) => {
      const rec = targets.get(enemyId);
      if (rec) lockHaloSlot.detach(rec);
      spawnRing(worldPosition, 0x58e8c8, 0.6, 1.5, 0.18, 0.35);
    }),

    bus.on('fire', ({ worldPosition, volleySize }) => {
      spawnRing(worldPosition, 0xdeff7c, 0.25, 1.45, 0.22, 0.68);
      if (volleySize >= 5) cameraFeel.kickFov(1.3, { decay: 5.5 });
    }),

    bus.on('hit', ({ enemyId, worldPosition, lethal }) => {
      if (lethal) return;
      const rec = targets.get(enemyId);
      const isBoss = rec?.kind === 'parent-core';
      spawnRing(worldPosition, isBoss ? 0xff48d8 : 0xd86aff, 0.8, isBoss ? 6.8 : 2.8, 0.34, 0.82);
      spawnBurst(worldPosition, isBoss ? 0xd8ff72 : 0xdf66ff, isBoss ? 10 : 6, isBoss ? 11 : 6.5, 0.45, false);
      if (isBoss) cameraFeel.shake(0.24, { decay: 3.6 });
    }),

    bus.on('stage', ({ worldPosition }) => {
      // Parent Organism Stage 1 torn half-loose from the crown!
      spawnRing(worldPosition, 0xff44d2, 2.0, 15.0, 0.68, 0.9);
      spawnRing(worldPosition, 0x86ffb8, 1.5, 18.0, 0.85, 0.92);
      spawnBurst(worldPosition, 0xc844ff, 14, 13, 0.7, false);
      spawnBurst(worldPosition, 0xd8ff76, 12, 10, 0.95, true);
      healFlash = Math.min(1, healFlash + 0.45);
      cameraFeel.kickFov(3.0, { decay: 3.2 });
      cameraFeel.shake(0.45, { decay: 2.5 });
    }),

    bus.on('kill', ({ enemyId, worldPosition }) => {
      const rec = targets.get(enemyId);
      const isBoss = rec?.kind === 'parent-core';
      if (rec) {
        lockHaloSlot.detach(rec);
        targets.delete(enemyId);
      }

      if (isBoss) {
        // Monumental cleansing burst when the Parent Organism is torn completely loose!
        spawnRing(worldPosition, 0xdcff74, 2.4, 34.0, 1.45, 0.96);
        spawnRing(worldPosition, 0x3ef8be, 1.6, 26.0, 1.25, 0.92);
        spawnBurst(worldPosition, 0xc848ff, 20, 18, 0.9, false);
        spawnBurst(worldPosition, 0xd8ff78, 26, 14, 1.65, true);
        healFlash = 1.0;
        cameraFeel.kickFov(5.2, { decay: 1.8 });
        cameraFeel.shake(0.62, { decay: 2.0 });
      } else {
        // Sickly violet parasite dissolves into clean green-gold bioluminescence!
        spawnRing(worldPosition, 0x7effb4, 0.55, 3.6, 0.42, 0.82);
        spawnBurst(worldPosition, 0xc94aff, 6, 7.2, 0.42, false);
        spawnBurst(worldPosition, 0xc8ff70, 7, 5.4, 0.62, true);
      }
    }),

    bus.on('volley', ({ size, kills }) => {
      if (size >= 6 && kills === 6) {
        healFlash = Math.min(1, healFlash + 0.32);
        cameraFeel.kickFov(2.0, { decay: 3.8 });
      }
    }),

    bus.on('miss', ({ enemyId, worldPosition }) => {
      const rec = targets.get(enemyId);
      if (rec) {
        lockHaloSlot.detach(rec);
        targets.delete(enemyId);
      }
      spawnRing(worldPosition, 0x7c2cb8, 1.1, 0.3, 0.28, 0.45);
    }),

    bus.on('reject', ({ enemyIds }) => {
      cameraFeel.shake(0.24, { decay: 4.5 });
      for (const id of enemyIds) {
        const rec = targets.get(id);
        if (rec) spawnRing(rec.mesh.position, 0xff2c72, 0.7, 2.6, 0.32, 0.82);
      }
    }),

    bus.on('shielded', ({ shields }) => {
      cameraFeel.shake(0.2, { decay: 4.2 });
      for (const s of shields) {
        spawnRing(s.worldPosition, 0xc638ff, 0.8, 3.8, 0.36, 0.85);
      }
    }),

    bus.on('bossphase', ({ phase }) => {
      if (phase === 'exposed') {
        healFlash = Math.min(1, healFlash + 0.55);
        cameraFeel.kickFov(2.8, { decay: 2.8 });
      }
    }),

    bus.on('playerhit', () => {
      stingFlash = 1.0;
      cameraFeel.shake(0.75, { decay: 2.4, rollDegrees: 2.2 });
      cameraFeel.kickFov(-3.2, { decay: 4.5 });
    }),
  ];

  // ---- Factory methods passed to LockOnRunner -----------------------------

  function createEnemyMesh(kind: string, letter?: string): Object3D {
    const mesh = kind === 'letter' || letter
      ? createStrandlineLetterMesh(letter ?? 'A')
      : createParasiteMesh(kind);
    targets.enqueue({ kind, mesh });
    return mesh;
  }

  function setEnemyLocked(mesh: Object3D, locked: boolean) {
    if (mesh.userData.kind === 'letter') {
      setStrandlineLetterState(mesh, locked);
      return;
    }
    mesh.userData.locked = locked;
  }

  function setEnemyDenied(mesh: Object3D) {
    if (mesh.userData.kind === 'letter') {
      triggerLetterDenied(mesh);
      return;
    }
    mesh.userData.denyFlash = 1;
  }

  function createProjectileMesh(): Object3D {
    return createStrandlineProjectileMesh();
  }

  function createReticle(): Object3D {
    return createStrandlineReticle();
  }

  function setReticleActive(reticle: Object3D, active: boolean, lockCount: number) {
    updateStrandlineReticle(reticle, active, lockCount);
  }

  // ---- Dynamic underwater camera banking + Grand Pullback Finale ----------

  function updateAttractCamera({ camera, curve, modeTime }: {
    camera: PerspectiveCamera;
    curve: CatmullRomCurve3;
    modeTime: number;
    dt: number;
  }) {
    const base = curve.getPointAt(0);
    const lookBase = curve.getPointAt(0.06);
    camera.position.set(
      base.x + Math.sin(modeTime * 0.42) * 1.1,
      base.y + 0.8 + Math.cos(modeTime * 0.55) * 0.6,
      base.z + 2.5,
    );
    camera.lookAt(
      lookBase.x + Math.sin(modeTime * 0.34) * 1.4,
      lookBase.y + 4.2 + Math.cos(modeTime * 0.4) * 0.8,
      lookBase.z - 12,
    );
    latestCameraPos.copy(camera.position);
  }

  const tempLookDir = new Vector3();
  const pullbackTargetPos = new Vector3();
  const pullbackTargetLook = new Vector3();
  const blendedPos = new Vector3();
  const blendedLook = new Vector3();
  const bossAimTarget = new Vector3();
  const baseLookPoint = new Vector3();

  function updateCameraEffects({ camera, curve, runTime, runProgress, dt }: {
    camera: PerspectiveCamera;
    curve: CatmullRomCurve3;
    runTime: number;
    runProgress: number;
    dt: number;
  }) {
    // 1) Grand Pullback Finale: when the Parent Organism dies, pull back, and
    // back, and back until the entire glowing animal is heroically in frame!
    if (state.bossDestroyed && state.pullbackProgress > 0) {
      if (!pullbackStartPos || !pullbackStartLook) {
        pullbackStartPos = camera.position.clone();
        camera.getWorldDirection(tempLookDir);
        pullbackStartLook = camera.position.clone().addScaledVector(tempLookDir, 38);
      }

      const raw = state.pullbackProgress;
      const pullT = raw * raw * (3 - 2 * raw);

      pullbackTargetPos.set(
        state.bellPosition.x + 56,
        state.bellPosition.y - 36,
        state.bellPosition.z + 205,
      );
      pullbackTargetLook.set(
        state.bellPosition.x - 4,
        state.bellPosition.y - 20,
        state.bellPosition.z + 36,
      );

      blendedPos.copy(pullbackStartPos).lerp(pullbackTargetPos, pullT);
      blendedLook.copy(pullbackStartLook).lerp(pullbackTargetLook, Math.min(1, pullT * 1.35));

      camera.position.copy(blendedPos);
      camera.lookAt(blendedLook);
      cameraFeel.setFovOffset(pullT * 6.5, { response: 2.5 });
      cameraFeel.update(dt);
      latestCameraPos.copy(camera.position);
      return;
    }

    // 2) Scenic Green-Moon framing during the Wide Swing (Bars 4–8) and
    // Heroic Crown Framing during the Parent Organism boss fight (Bars 14–21).
    const inWideSwing = runTime >= WIDE_SWING_START && runTime <= DIVE_BACK_START;
    const widePhase = inWideSwing
      ? Math.sin(((runTime - WIDE_SWING_START) / (DIVE_BACK_START - WIDE_SWING_START)) * Math.PI)
      : 0;
    const bossFrameBlend = MathUtils.smoothstep(runTime, CROWN_BOSS_START - 1.4, CROWN_BOSS_START + 0.6);

    if (widePhase > 0.001 || bossFrameBlend > 0.001) {
      camera.getWorldDirection(tempLookDir);
      baseLookPoint.copy(camera.position).addScaledVector(tempLookDir, 42);
      if (bossFrameBlend > 0.001) {
        bossAimTarget.set(
          state.crownPosition.x,
          state.crownPosition.y + 1.2,
          state.crownPosition.z,
        );
        blendedLook.copy(baseLookPoint).lerp(bossAimTarget, bossFrameBlend * 0.78);
      } else {
        // Gentle scenic glance toward the giant translucent bell like a green moon
        bossAimTarget.set(
          state.bellPosition.x + 12,
          state.bellPosition.y - 6,
          state.bellPosition.z + 24,
        );
        blendedLook.copy(baseLookPoint).lerp(bossAimTarget, widePhase * 0.24);
      }
      camera.lookAt(blendedLook);
    }

    // 3) Graceful underwater banking into rail curves!
    const frameNow = sampleRailFrame(curve, runProgress);
    const frameAhead = sampleRailFrame(curve, Math.min(1, runProgress + 0.035));
    const turnSigned = frameAhead.tangent.dot(frameNow.right);
    const targetBank = MathUtils.clamp(-turnSigned * 0.62, -0.20, 0.20) * (1 - bossFrameBlend * 0.65);
    smoothedBank = MathUtils.lerp(smoothedBank, targetBank, Math.min(1, dt * 4.2));
    camera.rotateZ(smoothedBank);

    cameraFeel.setFovOffset(widePhase * 4.2 + bossFrameBlend * 2.4, { response: 2.4 });
    cameraFeel.update(dt);
    latestCameraPos.copy(camera.position);
  }

  function update(dt: number, elapsed: number, runTime: number, runProgress: number, running: boolean) {
    beatPulse = Math.max(0, beatPulse - dt * 3.2);
    healFlash = Math.max(0, healFlash - dt * 1.65);
    stingFlash = Math.max(0, stingFlash - dt * 2.8);

    // Drive TSL post-processing uniforms
    causticUniform.value = 0.22 + state.vitality * 0.36 + (state.bossDestroyed ? 0.28 : 0);
    healFlashUniform.value = healFlash;
    stingFlashUniform.value = stingFlash;

    // Update living jellyfish environment, strands, webbing, beads, and plankton
    env.update(dt, elapsed, running ? runTime : elapsed * 0.4, running ? runProgress : 0, beatPulse, state);

    // Animate all live enemies, letter glyphs, and rotating lock halos
    for (const rec of targets.values()) {
      if (rec.kind === 'letter') {
        animateLetterMesh(rec.mesh, dt);
      } else {
        animateParasiteMesh(rec.mesh, dt, elapsed);
      }
      if (rec.lockHalo) {
        rec.lockHalo.rotation.z += dt * 3.4;
      }
    }

    effects.update(dt, { cameraPos: latestCameraPos });
  }

  function dispose() {
    for (const off of unsubs) off();
    lockHaloSlot.clear(targets.values());
    targets.clear({ pending: true });
    effects.clear({ cameraPos: latestCameraPos });
    env.dispose();
    healFlashUniform.value = 0;
    stingFlashUniform.value = 0;
    causticUniform.value = 0.22;
  }

  return {
    createEnemyMesh,
    setEnemyLocked,
    setEnemyDenied,
    createProjectileMesh,
    createReticle,
    setReticleActive,
    triggerWebbingDieback,
    updateAttractCamera,
    updateCameraEffects,
    update,
    dispose,
  };
}
