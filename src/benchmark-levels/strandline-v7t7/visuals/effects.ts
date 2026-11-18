import {
  AdditiveBlending,
  CircleGeometry,
  Color,
  DynamicDrawUsage,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  MeshLambertMaterial,
  OctahedronGeometry,
  Quaternion,
  RingGeometry,
  Scene,
  SphereGeometry,
  TetrahedronGeometry,
  Vector3,
} from 'three';
import type { BufferGeometry, Camera, Material } from 'three';
import type { Latch } from '../story';
import { STRANDS, STRAND_STEP, strandSway, worldClock } from '../world';

// Leaf: fixed-size instanced pools for every transient effect in the level.
// Nothing here allocates during a run, so the frame cost at second 59 is the
// frame cost at second 2. Callers pass every colour, size, and lifetime.

const SCRATCH_MATRIX = new Matrix4();
const SCRATCH_POSITION = new Vector3();
const SCRATCH_SCALE = new Vector3();
const SCRATCH_QUATERNION = new Quaternion();
const SCRATCH_COLOR = new Color();
const ZERO_MATRIX = new Matrix4().makeScale(0, 0, 0);
const IDENTITY_QUATERNION = new Quaternion();

type Pool<T> = {
  mesh: InstancedMesh;
  items: T[];
  cursor: number;
};

function createPool<T>(scene: Scene, geometry: BufferGeometry, material: Material, count: number, make: () => T): Pool<T> {
  const mesh = new InstancedMesh(geometry, material, count);
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.userData.raildIgnoreOcclusion = true;
  for (let i = 0; i < count; i += 1) {
    mesh.setMatrixAt(i, ZERO_MATRIX);
    mesh.setColorAt(i, SCRATCH_COLOR.setRGB(0, 0, 0));
  }
  if (mesh.instanceColor) mesh.instanceColor.setUsage(DynamicDrawUsage);
  scene.add(mesh);
  const items: T[] = [];
  for (let i = 0; i < count; i += 1) items.push(make());
  return { mesh, items, cursor: 0 };
}

function claim<T extends { life: number; age: number }>(pool: Pool<T>): T {
  // Prefer a dead slot; otherwise recycle round-robin.
  for (let n = 0; n < pool.items.length; n += 1) {
    const index = (pool.cursor + n) % pool.items.length;
    const item = pool.items[index];
    if (item.age >= item.life) {
      pool.cursor = (index + 1) % pool.items.length;
      return item;
    }
  }
  const item = pool.items[pool.cursor];
  pool.cursor = (pool.cursor + 1) % pool.items.length;
  return item;
}

type Mote = {
  age: number;
  life: number;
  position: Vector3;
  velocity: Vector3;
  drag: number;
  rise: number;
  size: number;
  color: Color;
};

type Ring = {
  age: number;
  life: number;
  position: Vector3;
  from: number;
  to: number;
  color: Color;
};

type Shard = {
  age: number;
  life: number;
  position: Vector3;
  velocity: Vector3;
  axis: Vector3;
  spin: number;
  size: number;
  color: Color;
};

type Rider = {
  age: number;
  life: number;
  latch: Latch | null;
  d: number;
  speed: number;
  color: Color;
  size: number;
  trail: number;
};

export type MoteSpec = {
  position: Vector3;
  color: Color;
  count: number;
  speed: number;
  size: number;
  life: number;
  /** Fraction of velocity lost per second-ish; water is thick. */
  drag?: number;
  /** Upward drift in units/s: bubbles and freed light rise. */
  rise?: number;
  /** Bias direction (optional) and how strongly it is followed. */
  direction?: Vector3;
  spread?: number;
};

export type Effects = ReturnType<typeof createEffects>;

export function createEffects(scene: Scene) {
  const glow = () => new MeshBasicMaterial({ color: 0xffffff, transparent: true, blending: AdditiveBlending, depthWrite: false, fog: false });

  const motes = createPool<Mote>(scene, new OctahedronGeometry(1, 0), glow(), 640, () => ({
    age: 1, life: 0, position: new Vector3(), velocity: new Vector3(), drag: 2, rise: 0, size: 0.1, color: new Color(),
  }));
  const rings = createPool<Ring>(scene, new RingGeometry(0.9, 1, 48), glow(), 56, () => ({
    age: 1, life: 0, position: new Vector3(), from: 0, to: 1, color: new Color(),
  }));
  const discs = createPool<Ring>(scene, new CircleGeometry(1, 24), glow(), 28, () => ({
    age: 1, life: 0, position: new Vector3(), from: 0, to: 1, color: new Color(),
  }));
  const shards = createPool<Shard>(scene, new TetrahedronGeometry(1, 0), new MeshLambertMaterial({ color: 0xffffff, flatShading: true }), 140, () => ({
    age: 1, life: 0, position: new Vector3(), velocity: new Vector3(), axis: new Vector3(0, 1, 0), spin: 0, size: 0.2, color: new Color(),
  }));
  const riders = createPool<Rider>(scene, new SphereGeometry(1, 8, 6), glow(), 28, () => ({
    age: 1, life: 0, latch: null, d: 0, speed: 0, color: new Color(), size: 0.4, trail: 0,
  }));

  function burst(spec: MoteSpec) {
    for (let i = 0; i < spec.count; i += 1) {
      const mote = claim(motes);
      mote.age = 0;
      mote.life = spec.life * (0.6 + Math.random() * 0.7);
      mote.position.copy(spec.position);
      mote.velocity.set(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1).normalize();
      if (spec.direction) mote.velocity.lerp(spec.direction, 1 - (spec.spread ?? 0.5)).normalize();
      mote.velocity.multiplyScalar(spec.speed * (0.35 + Math.random() * 0.85));
      mote.drag = spec.drag ?? 2.6;
      mote.rise = (spec.rise ?? 0) * (0.5 + Math.random());
      mote.size = spec.size * (0.6 + Math.random() * 0.8);
      mote.color.copy(spec.color);
    }
  }

  function ring(position: Vector3, color: Color, from: number, to: number, life: number) {
    const item = claim(rings);
    item.age = 0;
    item.life = life;
    item.position.copy(position);
    item.from = from;
    item.to = to;
    item.color.copy(color);
  }

  function flash(position: Vector3, color: Color, from: number, to: number, life: number) {
    const item = claim(discs);
    item.age = 0;
    item.life = life;
    item.position.copy(position);
    item.from = from;
    item.to = to;
    item.color.copy(color);
  }

  function chunks(position: Vector3, color: Color, count: number, speed: number, size: number, life: number) {
    for (let i = 0; i < count; i += 1) {
      const shard = claim(shards);
      shard.age = 0;
      shard.life = life * (0.7 + Math.random() * 0.6);
      shard.position.copy(position);
      shard.velocity.set(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1).normalize().multiplyScalar(speed * (0.4 + Math.random() * 0.8));
      shard.axis.set(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1).normalize();
      shard.spin = 3 + Math.random() * 9;
      shard.size = size * (0.5 + Math.random());
      shard.color.copy(color);
    }
  }

  /** Light running along a strand from a latch point: `speed` is signed (negative runs toward the crown). */
  function strandPulse(latch: Latch, color: Color, speed: number, life: number, size: number) {
    const rider = claim(riders);
    rider.age = 0;
    rider.life = life;
    rider.latch = latch;
    rider.d = latch.d;
    rider.speed = speed;
    rider.color.copy(color);
    rider.size = size;
    rider.trail = 0;
  }

  const swayScratch = new Vector3();

  function strandPoint(latch: Latch, d: number, out: Vector3) {
    const strand = STRANDS[latch.strand];
    const f = Math.min(strand.points.length - 1.001, Math.max(0, (d - 1) / STRAND_STEP));
    const k = Math.floor(f);
    out.copy(strand.points[k]).lerp(strand.points[k + 1], f - k);
    return out.add(strandSway(d, strand.phase, worldClock.t, swayScratch));
  }

  /** Things that go off in the player's face shrink with range, so nothing fills the frame. */
  const NEAR_RANGE = 9;
  const nearScale = (position: Vector3, camera: Camera) => Math.min(1, Math.max(0.06, position.distanceTo(camera.position) / NEAR_RANGE));

  function update(dt: number, camera: Camera, animalOffset: Vector3) {
    const cameraQuaternion = camera.quaternion;

    for (let i = 0; i < motes.items.length; i += 1) {
      const mote = motes.items[i];
      if (mote.age >= mote.life) continue;
      mote.age += dt;
      if (mote.age >= mote.life) {
        motes.mesh.setMatrixAt(i, ZERO_MATRIX);
        continue;
      }
      const k = mote.age / mote.life;
      mote.velocity.multiplyScalar(Math.exp(-mote.drag * dt));
      mote.velocity.y += mote.rise * dt;
      mote.position.addScaledVector(mote.velocity, dt);
      const size = mote.size * (1 - k * k) * nearScale(mote.position, camera);
      SCRATCH_MATRIX.compose(mote.position, IDENTITY_QUATERNION, SCRATCH_SCALE.setScalar(size));
      motes.mesh.setMatrixAt(i, SCRATCH_MATRIX);
      motes.mesh.setColorAt(i, SCRATCH_COLOR.copy(mote.color).multiplyScalar(1 - k));
    }
    motes.mesh.instanceMatrix.needsUpdate = true;
    if (motes.mesh.instanceColor) motes.mesh.instanceColor.needsUpdate = true;

    for (const pool of [rings, discs]) {
      for (let i = 0; i < pool.items.length; i += 1) {
        const item = pool.items[i];
        if (item.age >= item.life) continue;
        item.age += dt;
        if (item.age >= item.life) {
          pool.mesh.setMatrixAt(i, ZERO_MATRIX);
          continue;
        }
        const k = item.age / item.life;
        const eased = 1 - (1 - k) ** 3;
        const scale = (item.from + (item.to - item.from) * eased) * nearScale(item.position, camera);
        SCRATCH_MATRIX.compose(item.position, cameraQuaternion, SCRATCH_SCALE.setScalar(Math.max(0.001, scale)));
        pool.mesh.setMatrixAt(i, SCRATCH_MATRIX);
        pool.mesh.setColorAt(i, SCRATCH_COLOR.copy(item.color).multiplyScalar((1 - k) ** 1.5));
      }
      pool.mesh.instanceMatrix.needsUpdate = true;
      if (pool.mesh.instanceColor) pool.mesh.instanceColor.needsUpdate = true;
    }

    for (let i = 0; i < shards.items.length; i += 1) {
      const shard = shards.items[i];
      if (shard.age >= shard.life) continue;
      shard.age += dt;
      if (shard.age >= shard.life) {
        shards.mesh.setMatrixAt(i, ZERO_MATRIX);
        continue;
      }
      const k = shard.age / shard.life;
      shard.velocity.multiplyScalar(Math.exp(-2.2 * dt));
      shard.velocity.y -= 1.6 * dt; // dead things sink
      shard.position.addScaledVector(shard.velocity, dt);
      SCRATCH_QUATERNION.setFromAxisAngle(shard.axis, shard.age * shard.spin);
      SCRATCH_MATRIX.compose(shard.position, SCRATCH_QUATERNION, SCRATCH_SCALE.setScalar(shard.size * (1 - k * k * k) * nearScale(shard.position, camera)));
      shards.mesh.setMatrixAt(i, SCRATCH_MATRIX);
      shards.mesh.setColorAt(i, shard.color);
    }
    shards.mesh.instanceMatrix.needsUpdate = true;
    if (shards.mesh.instanceColor) shards.mesh.instanceColor.needsUpdate = true;

    for (let i = 0; i < riders.items.length; i += 1) {
      const rider = riders.items[i];
      if (rider.age >= rider.life || !rider.latch) continue;
      rider.age += dt;
      rider.d += rider.speed * dt;
      const strand = STRANDS[rider.latch.strand];
      if (rider.age >= rider.life || rider.d < 1 || rider.d > strand.length - 2) {
        rider.age = rider.life;
        riders.mesh.setMatrixAt(i, ZERO_MATRIX);
        continue;
      }
      const k = rider.age / rider.life;
      strandPoint(rider.latch, rider.d, SCRATCH_POSITION).add(animalOffset);
      const fade = Math.min(1, k * 8) * (1 - k);
      SCRATCH_MATRIX.compose(SCRATCH_POSITION, IDENTITY_QUATERNION, SCRATCH_SCALE.setScalar(rider.size * (0.7 + fade)));
      riders.mesh.setMatrixAt(i, SCRATCH_MATRIX);
      riders.mesh.setColorAt(i, SCRATCH_COLOR.copy(rider.color).multiplyScalar(fade * 1.6));
      // A wake of sparks left hanging where the light has been.
      rider.trail += dt;
      if (rider.trail > 0.03) {
        rider.trail = 0;
        burst({ position: SCRATCH_POSITION, color: SCRATCH_COLOR.copy(rider.color).multiplyScalar(fade), count: 1, speed: 0.8, size: 0.2, life: 0.55, rise: 0.6 });
      }
    }
    riders.mesh.instanceMatrix.needsUpdate = true;
    if (riders.mesh.instanceColor) riders.mesh.instanceColor.needsUpdate = true;
  }

  function reset() {
    for (const pool of [motes, rings, discs, shards, riders] as Array<Pool<{ age: number; life: number }>>) {
      for (let i = 0; i < pool.items.length; i += 1) {
        pool.items[i].age = pool.items[i].life;
        pool.mesh.setMatrixAt(i, ZERO_MATRIX);
      }
      pool.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  return { burst, ring, flash, chunks, strandPulse, update, reset };
}
