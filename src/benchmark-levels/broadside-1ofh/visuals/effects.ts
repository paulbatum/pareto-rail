import {
  AdditiveBlending,
  BoxGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  IcosahedronGeometry,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  OctahedronGeometry,
  RingGeometry,
  Scene,
  Vector3,
} from 'three';
import { createAdditiveBasicMaterial, createTransientEffectPool } from '../../../engine/visual-kit';
import { CRIMSON, CYAN, hdr, ICE_WHITE, MOLTEN_GOLD, MOLTEN_ORANGE } from './palette';

// Shared geometries (never allocated per burst, zero geometry leaks!)
const ringGeo = new RingGeometry(0.65, 1.0, 20);
const sparkGeo = new OctahedronGeometry(0.28, 0);
const orbGeo = new IcosahedronGeometry(0.95, 1);
const beamGeo = new CylinderGeometry(0.18, 0.18, 1, 6);
beamGeo.rotateX(Math.PI / 2);
const trailGeo = new BoxGeometry(0.24, 0.24, 0.85);

type RingEffect = {
  mesh: Mesh;
  mat: MeshBasicMaterial;
  startScale: number;
  endScale: number;
  age: number;
  life: number;
};

type BurstEffect = {
  group: Group;
  meshes: Mesh[];
  velocities: Vector3[];
  mat: MeshBasicMaterial;
  age: number;
  life: number;
};

type FlashOrbEffect = {
  mesh: Mesh;
  mat: MeshBasicMaterial;
  maxScale: number;
  age: number;
  life: number;
};

type BeamEffect = {
  mesh: Mesh;
  mat: MeshBasicMaterial;
  baseRadius: number;
  age: number;
  life: number;
};

type TrailEffect = {
  mesh: Mesh;
  mat: MeshBasicMaterial;
  age: number;
  life: number;
};

let effectRoot: Group | null = null;

const ringPool = createTransientEffectPool<RingEffect, Group>({
  update(e, t) {
    const ease = 1 - (1 - t) ** 2;
    e.mesh.scale.setScalar(MathUtils.lerp(e.startScale, e.endScale, ease));
    e.mat.opacity = (1 - t) * 0.92;
  },
  dispose(e, root) {
    root.remove(e.mesh);
    e.mat.dispose();
  },
});

const burstPool = createTransientEffectPool<BurstEffect, Group>({
  update(e, t, dt) {
    for (let i = 0; i < e.meshes.length; i += 1) {
      const m = e.meshes[i];
      m.position.addScaledVector(e.velocities[i], dt);
      e.velocities[i].multiplyScalar(Math.exp(-2.2 * dt));
      m.rotation.x += dt * 5;
      m.rotation.y += dt * 4;
      m.scale.setScalar(Math.max(0.01, 1 - t));
    }
    e.mat.opacity = (1 - t) * 0.95;
  },
  dispose(e, root) {
    root.remove(e.group);
    e.mat.dispose();
  },
});

const orbPool = createTransientEffectPool<FlashOrbEffect, Group>({
  update(e, t) {
    const scale = MathUtils.lerp(0.35, e.maxScale, 1 - (1 - t) ** 3);
    e.mesh.scale.setScalar(scale);
    e.mat.opacity = (1 - t) ** 1.6 * 0.9;
  },
  dispose(e, root) {
    root.remove(e.mesh);
    e.mat.dispose();
  },
});

const beamPool = createTransientEffectPool<BeamEffect, Group>({
  update(e, t) {
    const radius = e.baseRadius * Math.max(0.05, 1 - t * 0.85);
    e.mesh.scale.x = radius;
    e.mesh.scale.y = radius;
    e.mat.opacity = (1 - t) ** 1.4;
  },
  dispose(e, root) {
    root.remove(e.mesh);
    e.mat.dispose();
  },
});

const trailPool = createTransientEffectPool<TrailEffect, Group>({
  update(e, t) {
    e.mesh.scale.setScalar(Math.max(0.05, 1 - t));
    e.mat.opacity = (1 - t) * 0.85;
  },
  dispose(e, root) {
    root.remove(e.mesh);
    e.mat.dispose();
  },
});

export function createEffects(scene: Scene) {
  if (effectRoot) {
    resetEffects();
    effectRoot.removeFromParent();
  }
  effectRoot = new Group();
  effectRoot.userData.raildIgnoreOcclusion = true;
  scene.add(effectRoot);
  return effectRoot;
}

export function resetEffects() {
  if (!effectRoot) return;
  ringPool.clear(effectRoot);
  burstPool.clear(effectRoot);
  orbPool.clear(effectRoot);
  beamPool.clear(effectRoot);
  trailPool.clear(effectRoot);
}

export function updateEffects(dt: number) {
  if (!effectRoot) return;
  ringPool.update(dt, effectRoot);
  burstPool.update(dt, effectRoot);
  orbPool.update(dt, effectRoot);
  beamPool.update(dt, effectRoot);
  trailPool.update(dt, effectRoot);
}

export function spawnShockRing(
  position: Vector3,
  color: Color,
  startScale = 0.8,
  endScale = 7.5,
  life = 0.42,
  lookAt?: Vector3,
) {
  if (!effectRoot || ringPool.size > 48) return;
  const mat = createAdditiveBasicMaterial({
    color: hdr(color, 1.55),
    opacity: 0.92,
    side: DoubleSide,
  });
  const mesh = new Mesh(ringGeo, mat);
  mesh.position.copy(position);
  if (lookAt) mesh.lookAt(lookAt);
  mesh.scale.setScalar(startScale);
  effectRoot.add(mesh);
  ringPool.add({ mesh, mat, startScale, endScale, age: 0, life });
}

export function spawnExplosion(
  position: Vector3,
  color: Color = MOLTEN_ORANGE,
  scale = 1.0,
  sparkCount = 8,
  lookAt?: Vector3,
) {
  if (!effectRoot) return;

  // Bright core flash orb
  if (orbPool.size < 36) {
    const orbMat = createAdditiveBasicMaterial({
      color: hdr(color, 1.9),
      opacity: 0.92,
    });
    const orb = new Mesh(orbGeo, orbMat);
    orb.position.copy(position);
    effectRoot.add(orb);
    orbPool.add({ mesh: orb, mat: orbMat, maxScale: 3.4 * scale, age: 0, life: 0.34 * Math.sqrt(scale) });
  }

  // Expanding shockwave ring
  spawnShockRing(position, color, 0.7 * scale, 6.8 * scale, 0.38 * Math.sqrt(scale), lookAt);

  // Flying molten/cyan debris sparks
  if (burstPool.size < 32) {
    const group = new Group();
    group.position.copy(position);
    const mat = createAdditiveBasicMaterial({ color: hdr(color, 1.7), opacity: 0.95 });
    const meshes: Mesh[] = [];
    const velocities: Vector3[] = [];
    const count = Math.min(12, sparkCount);
    for (let i = 0; i < count; i += 1) {
      const m = new Mesh(sparkGeo, mat);
      m.scale.setScalar((0.75 + Math.random() * 0.75) * scale);
      group.add(m);
      meshes.push(m);
      const dir = new Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
      velocities.push(dir.multiplyScalar((10 + Math.random() * 18) * scale));
    }
    effectRoot.add(group);
    burstPool.add({ group, meshes, velocities, mat, age: 0, life: 0.48 * Math.sqrt(scale) });
  }
}

export function spawnCapitalBeam(
  from: Vector3,
  to: Vector3,
  color: Color = CYAN,
  radius = 1.15,
  life = 0.55,
) {
  if (!effectRoot || beamPool.size > 40) return;
  const dist = from.distanceTo(to);
  if (dist < 1) return;
  const mat = new MeshBasicMaterial({
    color: hdr(color, 1.85),
    transparent: true,
    opacity: 0.95,
    blending: AdditiveBlending,
    depthWrite: false,
  });
  const mesh = new Mesh(beamGeo, mat);
  mesh.position.copy(from).lerp(to, 0.5);
  mesh.lookAt(to);
  mesh.scale.set(radius, radius, dist);
  effectRoot.add(mesh);
  beamPool.add({ mesh, mat, baseRadius: radius, age: 0, life });

  // Muzzle flare & distant hull impact flash
  if (orbPool.size < 36) {
    const muzzleMat = createAdditiveBasicMaterial({ color: hdr(ICE_WHITE, 2.0), opacity: 0.9 });
    const muzzle = new Mesh(orbGeo, muzzleMat);
    muzzle.position.copy(from);
    effectRoot.add(muzzle);
    orbPool.add({ mesh: muzzle, mat: muzzleMat, maxScale: radius * 4.5, age: 0, life: 0.28 });
  }
}

export function spawnProjectileTrail(position: Vector3, quaternion: Mesh['quaternion'], color: Color = CYAN) {
  if (!effectRoot || trailPool.size > 64) return;
  const mat = createAdditiveBasicMaterial({ color: hdr(color, 1.5), opacity: 0.85 });
  const mesh = new Mesh(trailGeo, mat);
  mesh.position.copy(position);
  mesh.quaternion.copy(quaternion);
  effectRoot.add(mesh);
  trailPool.add({ mesh, mat, age: 0, life: 0.18 });
}

export function spawnFlagshipDetonationBurst(center: Vector3, spread = 40) {
  const offset = new Vector3(
    (Math.random() - 0.5) * spread * 1.4,
    (Math.random() - 0.5) * spread * 0.7,
    (Math.random() - 0.5) * spread * 3.2,
  );
  const pos = center.clone().add(offset);
  const col = Math.random() > 0.35 ? MOLTEN_ORANGE : Math.random() > 0.5 ? MOLTEN_GOLD : CRIMSON;
  spawnExplosion(pos, col, 2.6 + Math.random() * 2.2, 8);
}
