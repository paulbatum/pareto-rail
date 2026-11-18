import {
  AdditiveBlending,
  Color,
  DoubleSide,
  Group,
  InstancedMesh,
  MeshBasicMaterial,
  Object3D,
  OctahedronGeometry,
  RingGeometry,
  Vector3,
  type PerspectiveCamera,
  type Scene,
} from 'three';
import type { EventBus } from '../../../events';
import { randomStream } from './yard';
import { aim, denied, locked, reticle, shot, target } from './targets';
export { battlefield } from './battlefield';

const sea = 0x5af4ff,
  flash = 0xffe2ad,
  fire = 0xff763e;
type Fragment = {
  pos: Vector3;
  vel: Vector3;
  age: number;
  life: number;
  radius: number;
  stretch: number;
  color: number;
};
type Wave = { pos: Vector3; age: number; life: number; start: number; end: number; color: number };
export function combatVisuals(scene: Scene, camera: PerspectiveCamera, bus: EventBus) {
  const root = new Group();
  scene.add(root);
  const rng = randomStream(81254),
    particles: Fragment[] = [],
    waves: Wave[] = [];
  const glow = new MeshBasicMaterial({
    color: 0xffffff,
    blending: AdditiveBlending,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
  });
  const shards = new InstancedMesh(new OctahedronGeometry(1), glow, 480);
  const rings = new InstancedMesh(new RingGeometry(0.958, 1, 50), glow, 72);
  for (const mesh of [shards, rings]) {
    mesh.count = 0;
    mesh.frustumCulled = false;
    root.add(mesh);
  }
  const pending: Object3D[] = [],
    alive = new Map<number, Object3D>(),
    kinds = new Map<number, string>();
  const dummy = new Object3D(),
    tone = new Color(),
    front = new Vector3(0, 0, 1),
    v = new Vector3();
  function ring(p: Vector3, start: number, end: number, life: number, color: number) {
    if (waves.length >= 72) waves.shift();
    waves.push({ pos: p.clone(), age: 0, life, start, end, color });
  }
  function burst(p: Vector3, count: number, size: number, color: number) {
    for (let i = 0; i < count; i++) {
      if (particles.length >= 480) particles.shift();
      v.set(rng() * 2 - 1, rng() * 2 - 1, rng() * 2 - 1)
        .normalize()
        .multiplyScalar((0.7 + rng() * 6) * size);
      particles.push({
        pos: p.clone(),
        vel: v.clone(),
        age: 0,
        life: 0.25 + rng() * 0.63,
        radius: (0.058 + rng() * 0.13) * size,
        stretch: 2 + rng() * 3.6,
        color: i % 4 === 0 ? flash : color,
      });
    }
  }
  const offs = [
    bus.on('runstart', () => {
      alive.clear();
      pending.length = 0;
      kinds.clear();
      particles.length = waves.length = 0;
    }),
    bus.on('spawn', ({ enemyId, worldPosition, kind }) => {
      const m = pending.shift();
      if (m) alive.set(enemyId, m);
      kinds.set(enemyId, kind);
      if (kind !== 'letter') ring(worldPosition, 2.7, 1.28, 0.35, fire);
    }),
    bus.on('lock', ({ worldPosition, lockCount }) => {
      ring(worldPosition, 2.8, 1.16, 0.22, sea);
      if (lockCount === 6) burst(worldPosition, 12, 0.55, sea);
    }),
    bus.on('unlock', ({ worldPosition }) => ring(worldPosition, 1.0, 2.15, 0.17, sea)),
    bus.on('fire', ({ worldPosition, volleySize, indexInVolley }) => {
      burst(worldPosition, 4, 0.58, sea);
      if (volleySize === 6 && indexInVolley === 0) ring(worldPosition, 0.35, 4, 0.33, sea);
    }),
    bus.on('hit', ({ worldPosition }) => {
      burst(worldPosition, 10, 1, flash);
      ring(worldPosition, 0.2, 2.2, 0.18, flash);
    }),
    bus.on('kill', ({ enemyId, worldPosition, letter }) => {
      const k = kinds.get(enemyId),
        large = k === 'generator' || k === 'reactor';
      burst(worldPosition, large ? 55 : letter ? 9 : 22, large ? 2.4 : 1.0, letter ? sea : fire);
      ring(worldPosition, 0.4, large ? 12 : 4.1, large ? 0.72 : 0.45, letter ? sea : fire);
      if (large) ring(worldPosition, 1, 8, 0.37, flash);
      alive.delete(enemyId);
      kinds.delete(enemyId);
    }),
    bus.on('miss', ({ enemyId, worldPosition }) => {
      burst(worldPosition, 5, 0.68, fire);
      alive.delete(enemyId);
      kinds.delete(enemyId);
    }),
    bus.on('shielded', ({ shields }) => {
      for (const s of shields) ring(s.worldPosition, 1, 5, 0.35, fire);
    }),
    bus.on('reject', ({ requiredEnemyIds }) => {
      for (const id of requiredEnemyIds ?? []) {
        const m = alive.get(id);
        if (m) ring(m.position, 1.7, 2.25, 0.26, fire);
      }
    }),
  ];
  function update(dt: number) {
    for (const m of alive.values()) {
      const bracket = m.getObjectByName('lock');
      if (!bracket?.visible) continue;
      bracket.quaternion.copy(m.quaternion).invert().multiply(camera.quaternion);
      if (m.userData.denial > 0) {
        m.userData.denial -= dt;
        if (m.userData.denial <= 0) bracket.visible = false;
      }
    }
    let n = 0;
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.age += dt;
      if (p.age >= p.life) {
        particles.splice(i, 1);
        continue;
      }
      p.pos.addScaledVector(p.vel, dt);
      const a = 1 - p.age / p.life;
      dummy.position.copy(p.pos);
      dummy.quaternion.setFromUnitVectors(front, v.copy(p.vel).normalize());
      dummy.scale.set(p.radius * a, p.radius * a, p.radius * p.stretch * a);
      dummy.updateMatrix();
      shards.setMatrixAt(n, dummy.matrix);
      shards.setColorAt(n++, tone.setHex(p.color).multiplyScalar(0.75 + a * 2.5));
    }
    shards.count = n;
    n = 0;
    for (let i = waves.length - 1; i >= 0; i--) {
      const w = waves[i];
      w.age += dt;
      if (w.age >= w.life) {
        waves.splice(i, 1);
        continue;
      }
      const a = w.age / w.life;
      dummy.position.copy(w.pos);
      dummy.quaternion.copy(camera.quaternion);
      dummy.scale.setScalar(w.start + (w.end - w.start) * (1 - (1 - a) ** 2));
      dummy.updateMatrix();
      rings.setMatrixAt(n, dummy.matrix);
      rings.setColorAt(n++, tone.setHex(w.color).multiplyScalar((1 - a) * 2));
    }
    rings.count = n;
    for (const mesh of [shards, rings]) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }
  return {
    factories: {
      createEnemyMesh(kind: string, letter?: string) {
        const m = target(kind, letter);
        pending.push(m);
        return m;
      },
      setEnemyLocked: locked,
      setEnemyDenied: denied,
      createReticle: reticle,
      setReticleActive: aim,
      createProjectileMesh: shot,
    },
    update,
    dispose() {
      offs.forEach((off) => off());
      scene.remove(root);
      shards.geometry.dispose();
      rings.geometry.dispose();
      glow.dispose();
      shards.dispose();
      rings.dispose();
    },
  };
}
