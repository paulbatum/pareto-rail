import {
  Color, DoubleSide, Group, InstancedMesh, MathUtils, Mesh, MeshBasicMaterial, Object3D, OctahedronGeometry,
  PerspectiveCamera, RingGeometry, Scene, Vector3,
} from 'three';
import type { EventBus } from '../../../events';
import type { VisualFactories } from '../../../engine/types';
import type { BattleState } from '../gameplay';
import { createBattle } from './environment';
import { crimson, frost, gold, hot, ice, solid } from './palette';
import { createTargetModels } from './targets';

type Target = { mesh: Object3D; kind: string; lock: Object3D; denied: Object3D; core?: Object3D };
type Burst = { age: number; life: number; position: Vector3; tint: number; size: number; count: number; seed: number; pull: number };
type Ripple = { age: number; life: number; position: Vector3; tint: number; size: number; growth: number };

export function createVisuals(scene: Scene, camera: PerspectiveCamera, bus: EventBus, state: BattleState) {
  const battlefield = createBattle(scene, camera, state);
  const models = createTargetModels();
  const targets = new Map<number, Target>();
  const pending: Object3D[] = [];
  const effects = new Group();
  effects.userData.raildIgnoreOcclusion = true;
  scene.add(effects);
  const dust = new InstancedMesh(new OctahedronGeometry(1), solid(0xffffff, 1.6), 640);
  dust.count = 0;
  dust.frustumCulled = false;
  effects.add(dust);
  const rippleShape = new RingGeometry(0.93, 1, 6);
  const rings = Array.from({ length: 40 }, () => {
    const ring = new Mesh(rippleShape, new MeshBasicMaterial({
      color: ice, transparent: true, opacity: 0, depthWrite: false, side: DoubleSide,
    }));
    ring.visible = false;
    effects.add(ring);
    return ring;
  });
  const bursts: Burst[] = [];
  const ripples: Ripple[] = [];
  const tint = new Color();
  const aim = new Vector3();
  const object = new Object3D();
  let clock = 0;
  let flash = 0;
  let seed = 1;

  function ripple(position: Vector3, color: number, size: number, growth: number, life = 0.43) {
    if (ripples.length >= rings.length) ripples.shift();
    ripples.push({ age: 0, life, position, tint: color, size, growth });
  }

  function spray(position: Vector3, color: number, size: number, count: number, life = 0.61, pull = 0) {
    if (bursts.length >= 45) bursts.shift();
    bursts.push({ age: 0, life, position, tint: color, size, count, seed: seed++, pull });
  }

  function clear() {
    bursts.length = 0;
    ripples.length = 0;
    flash = 0;
    seed = 1;
  }

  const listen = [
    bus.on('runstart', () => { clear(); targets.clear(); pending.length = 0; }),
    bus.on('spawn', ({ enemyId, kind, worldPosition, letter }) => {
      const mesh = pending.shift();
      if (!mesh) return;
      targets.set(enemyId, {
        mesh, kind, lock: mesh.getObjectByName('lock')!, denied: mesh.getObjectByName('denied')!,
        core: mesh.getObjectByName('core-light'),
      });
      mesh.userData.birth = clock;
      if (letter || kind === 'reactor' && state.shields.size < 3) return;
      ripple(worldPosition, kind === 'shell' ? crimson : hot, 0.36, kind === 'generator' ? 3.5 : 2.15);
      spray(worldPosition, kind === 'shell' ? crimson : gold, 0.43, 5, 0.4, -1);
    }),
    bus.on('lock', ({ enemyId, worldPosition, letter, lockCount }) => {
      const target = targets.get(enemyId);
      if (!target) return;
      target.mesh.userData.lockAt = clock;
      const radius = target.mesh.userData.radius as number;
      ripple(worldPosition, ice, radius * 1.7, -radius * 0.75, letter ? 0.24 : 0.31);
      if (lockCount === 6 && !letter) spray(worldPosition, frost, 0.69, 12, 0.41);
    }),
    bus.on('unlock', ({ enemyId, worldPosition }) => {
      if (targets.has(enemyId)) ripple(worldPosition, 0x5499b2, 0.75, 1.05, 0.27);
    }),
    bus.on('fire', ({ worldPosition, volleySize, indexInVolley, letter }) => {
      if (letter) return;
      spray(worldPosition, ice, 0.12, 7, 0.25);
      if (indexInVolley === 0 || indexInVolley === undefined) {
        ripple(worldPosition, frost, 0.24, volleySize === 6 ? 1.65 : 0.88, 0.25);
      }
    }),
    bus.on('hit', ({ enemyId, worldPosition, lethal, stageCompleted }) => {
      if (lethal) return;
      const target = targets.get(enemyId);
      if (target) target.mesh.userData.hitAt = clock;
      ripple(worldPosition, stageCompleted ? gold : ice, 0.58, stageCompleted ? 3.1 : 1.75);
      spray(worldPosition, gold, 0.43, stageCompleted ? 27 : 12, 0.48);
    }),
    bus.on('kill', ({ enemyId, worldPosition, letter }) => {
      const kind = targets.get(enemyId)?.kind;
      targets.delete(enemyId);
      const heavy = kind === 'generator' || kind === 'reactor';
      const t = letter ? ice : heavy ? gold : hot;
      ripple(worldPosition, t, 0.64, heavy ? 9.5 : 3.6, heavy ? 0.8 : 0.41);
      spray(worldPosition, t, heavy ? 1.63 : 0.83, heavy ? 60 : 26, heavy ? 1.18 : 0.67);
      if (heavy) spray(worldPosition, crimson, 1.28, 28, 0.83);
    }),
    bus.on('miss', ({ enemyId, worldPosition, letter }) => {
      const kind = targets.get(enemyId)?.kind;
      targets.delete(enemyId);
      if (!state.running || letter || state.time > 59.5 || (kind === 'reactor' && state.shields.size < 3)) return;
      spray(worldPosition, kind === 'shell' ? crimson : 0xaf709a, 0.48, 12, 0.39, 1);
    }),
    bus.on('reject', ({ requiredEnemyIds, enemyIds }) => {
      for (const id of requiredEnemyIds?.length ? requiredEnemyIds : enemyIds) {
        const target = targets.get(id);
        if (target) ripple(target.mesh.position.clone(), gold, 0.6, 1.4, 0.32);
      }
    }),
    bus.on('playerhit', () => { flash = 1; }),
    bus.on('bossphase', ({ phase }) => {
      if (phase !== 'exposed') return;
      camera.getWorldDirection(aim);
      const point = camera.position.clone().addScaledVector(aim, 75);
      ripple(point, gold, 12, 49, 0.81);
      spray(point, hot, 5, 55, 0.96);
    }),
  ];

  const factories: VisualFactories = {
    createEnemyMesh(kind, letter) {
      const mesh = models.createEnemyMesh(kind, letter);
      pending.push(mesh);
      return mesh;
    },
    setEnemyLocked(mesh, locked, lockCount) {
      mesh.userData.lockCount = locked ? (lockCount ?? 1) : 0;
      const indicator = mesh.getObjectByName('lock');
      if (indicator) indicator.visible = locked;
    },
    setEnemyDenied(mesh) { mesh.userData.deniedUntil = clock + 0.42; },
    createProjectileMesh: models.createProjectileMesh,
    createReticle: models.createReticle,
    setReticleActive: models.setReticleActive,
  };

  function update(dt: number) {
    clock += dt;
    battlefield.update(dt);
    flash = Math.max(0, flash - dt * 2.7);
    if (flash > 0) {
      camera.rotateZ(Math.sin(clock * 45) * flash ** 2 * 0.013);
      camera.updateMatrixWorld();
    }
    for (const { mesh, lock, denied, core, kind } of targets.values()) {
      const data = mesh.userData;
      const born = clock - (data.birth as number);
      const lockAge = clock - (data.lockAt as number | undefined ?? -1);
      const hurt = clock - (data.hitAt as number | undefined ?? -1);
      const remaining = (data.deniedUntil as number | undefined ?? 0) - clock;
      denied.visible = remaining > 0 && Math.sin(remaining * 57) > -0.53;
      if (lock.visible) {
        lock.quaternion.copy(mesh.quaternion).invert().multiply(camera.quaternion);
        lock.scale.setScalar(1 + Math.max(0, 0.23 - lockAge) * 1.8);
      }
      const size = (kind === 'letter' ? 1 : 0.86 + MathUtils.smoothstep(born, 0, 0.27) * 0.14)
        * (1 + Math.max(0, 0.18 - hurt) * 0.75)
        * (denied.visible ? 0.935 : 1);
      mesh.scale.setScalar(size);
      if (core) {
        core.visible = !data.standby;
        core.rotation.z = Math.sin(clock * 3.8) * (kind === 'reactor' ? 0.72 : 0.22);
        core.scale.setScalar(0.94 + Math.sin(clock * 10) * 0.08);
      }
    }

    let count = 0;
    for (let i = bursts.length - 1; i >= 0; i--) {
      const b = bursts[i];
      const p = (b.age += dt) / b.life;
      if (p >= 1) { bursts.splice(i, 1); continue; }
      for (let j = 0; j < b.count && count < dust.instanceMatrix.count; j++) {
        const k = j + b.seed * 1.731;
        const angle = k * 2.39996;
        const y = Math.sin(k * 2.51);
        const radius = Math.sqrt(1 - y * y);
        const s = b.size * (0.37 + 0.63 * (0.5 + Math.cos(k * 1.93) * 0.5));
        const magnitude = b.size * ((b.pull < 0 ? 1 - p : Math.sqrt(p)) * 6.7 + 0.16);
        object.position.copy(b.position).add(aim.set(Math.cos(angle) * radius, y, Math.sin(angle) * radius).multiplyScalar(magnitude));
        object.rotation.set(angle + p * 3, k + p * 4, y);
        object.scale.set(s * 0.17, s * 0.19 * (1 - p), s * (0.58 - 0.52 * p));
        object.updateMatrix();
        dust.setMatrixAt(count, object.matrix);
        tint.setHex(j % 5 === 0 ? frost : b.tint).multiplyScalar((1 - p) * 1.8);
        dust.setColorAt(count++, tint);
      }
    }
    dust.count = count;
    dust.instanceMatrix.needsUpdate = true;
    if (dust.instanceColor) dust.instanceColor.needsUpdate = true;
    for (let i = ripples.length - 1; i >= 0; i--) {
      const r = ripples[i];
      r.age += dt;
      if (r.age >= r.life) ripples.splice(i, 1);
    }
    rings.forEach((ring, index) => {
      const r = ripples[index];
      ring.visible = !!r;
      if (!r) return;
      const p = r.age / r.life;
      ring.position.copy(r.position);
      ring.quaternion.copy(camera.quaternion);
      ring.rotateZ(Math.PI / 6 + p * 0.15);
      ring.scale.setScalar(r.size + r.growth * Math.sqrt(p));
      ring.material.color.setHex(r.tint).multiplyScalar(1.35);
      ring.material.opacity = (1 - p) ** 1.4 * 0.78;
    });
  }

  return {
    factories,
    update,
    dispose() {
      listen.forEach((off) => off());
      battlefield.dispose();
      models.dispose();
      dust.geometry.dispose();
      dust.material.dispose();
      dust.dispose();
      rippleShape.dispose();
      rings.forEach((ring) => ring.material.dispose());
      scene.remove(effects);
      clear();
      targets.clear();
      pending.length = 0;
    },
  };
}
