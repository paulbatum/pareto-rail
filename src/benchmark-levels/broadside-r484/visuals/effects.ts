import {
  BufferGeometry,
  Camera,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Quaternion,
  RingGeometry,
  Scene,
  TetrahedronGeometry,
  Vector3,
} from 'three';
import { additiveMaterialParameters, createAdditiveBasicMaterial } from '../../../engine/visual-kit';

// Effect pools. Everything here is allocated once: shrapnel is one instanced
// mesh, and rings, glints, fireballs, and beams are small fixed pools that
// are shown and hidden. Because the fight moves at the rail's airspeed, every
// effect carries a drift velocity — the caller decides how much of the
// camera's motion a burst inherits, so debris either hangs with the kill or
// streaks back past the canopy.

const SPARK_CAPACITY = 1100;
const RING_CAPACITY = 26;
const GLINT_CAPACITY = 16;
const FIREBALL_CAPACITY = 30;
const BEAM_CAPACITY = 20;

type Spark = {
  position: Vector3;
  velocity: Vector3;
  axis: Vector3;
  rotation: Quaternion;
  spin: number;
  color: Color;
  coolTo: Color | null;
  size: number;
  age: number;
  life: number;
  drag: number;
};

type Ring = { mesh: Mesh; color: Color; velocity: Vector3; age: number; life: number; from: number; to: number };
type Glint = { group: Group; materials: MeshBasicMaterial[]; color: Color; velocity: Vector3; age: number; life: number; scale: number };
type Fireball = { mesh: Mesh; color: Color; velocity: Vector3; age: number; life: number; from: number; to: number };
type Beam = {
  mesh: Mesh;
  color: Color;
  from: Vector3;
  to: Vector3;
  velocity: Vector3;
  width: number;
  age: number;
  life: number;
  /** 0: the whole beam flashes; >0: a bolt of this fractional length travels from → to. */
  bolt: number;
};

const sparks: Spark[] = [];
const rings: Ring[] = [];
const glints: Glint[] = [];
const fireballs: Fireball[] = [];
const beams: Beam[] = [];
let sparkMesh: InstancedMesh | null = null;

const scratchMatrix = new Matrix4();
const scratchQuaternion = new Quaternion();
const scratchScale = new Vector3();
const scratchColor = new Color();
const scratchA = new Vector3();
const scratchB = new Vector3();
const scratchC = new Vector3();
const scratchD = new Vector3();
const ZERO = new Vector3();

function hideFromChecks(mesh: Mesh | InstancedMesh) {
  mesh.userData.raildIgnoreOcclusion = true;
  mesh.raycast = () => {};
  mesh.frustumCulled = false;
}

function createDiscGeometry(segments: number) {
  const positions: number[] = [];
  const colors: number[] = [];
  for (let i = 0; i < segments; i += 1) {
    const a0 = (i / segments) * Math.PI * 2;
    const a1 = ((i + 1) / segments) * Math.PI * 2;
    positions.push(0, 0, 0, Math.cos(a0), Math.sin(a0), 0, Math.cos(a1), Math.sin(a1), 0);
    colors.push(1, 1, 1, 0, 0, 0, 0, 0, 0);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  return geometry;
}

export function createEffects(scene: Scene) {
  sparkMesh = new InstancedMesh(new TetrahedronGeometry(0.13, 0), createAdditiveBasicMaterial({ color: 0xffffff }), SPARK_CAPACITY);
  sparkMesh.count = 0;
  hideFromChecks(sparkMesh);
  scene.add(sparkMesh);

  const ringGeometry = new RingGeometry(0.94, 1, 48);
  for (let i = 0; i < RING_CAPACITY; i += 1) {
    const mesh = new Mesh(ringGeometry, createAdditiveBasicMaterial({ color: 0x000000, side: DoubleSide }));
    mesh.visible = false;
    hideFromChecks(mesh);
    scene.add(mesh);
    rings.push({ mesh, color: new Color(), velocity: new Vector3(), age: 0, life: -1, from: 0, to: 1 });
  }

  const bladeGeometry = new PlaneGeometry(1.8, 0.055);
  for (let i = 0; i < GLINT_CAPACITY; i += 1) {
    const group = new Group();
    const materials: MeshBasicMaterial[] = [];
    for (const rotation of [0, Math.PI / 2]) {
      const material = createAdditiveBasicMaterial({ color: 0x000000, side: DoubleSide });
      const blade = new Mesh(bladeGeometry, material);
      blade.rotation.z = rotation;
      hideFromChecks(blade);
      group.add(blade);
      materials.push(material);
    }
    group.visible = false;
    group.userData.raildIgnoreOcclusion = true;
    scene.add(group);
    glints.push({ group, materials, color: new Color(), velocity: new Vector3(), age: 0, life: -1, scale: 1 });
  }

  const discGeometry = createDiscGeometry(18);
  for (let i = 0; i < FIREBALL_CAPACITY; i += 1) {
    const mesh = new Mesh(discGeometry, new MeshBasicMaterial(additiveMaterialParameters({ color: 0x000000, vertexColors: true, side: DoubleSide })));
    mesh.visible = false;
    hideFromChecks(mesh);
    scene.add(mesh);
    fireballs.push({ mesh, color: new Color(), velocity: new Vector3(), age: 0, life: -1, from: 0, to: 1 });
  }

  for (let i = 0; i < BEAM_CAPACITY; i += 1) {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(new Float32Array(12), 3));
    geometry.setIndex([0, 1, 2, 1, 3, 2]);
    const mesh = new Mesh(geometry, createAdditiveBasicMaterial({ color: 0x000000, side: DoubleSide }));
    mesh.visible = false;
    hideFromChecks(mesh);
    scene.add(mesh);
    beams.push({ mesh, color: new Color(), from: new Vector3(), to: new Vector3(), velocity: new Vector3(), width: 1, age: 0, life: -1, bolt: 0 });
  }
}

function pushSpark(spark: Spark) {
  if (sparks.length >= SPARK_CAPACITY) sparks.shift();
  sparks.push(spark);
}

export type BurstOptions = {
  drift?: Vector3;
  life?: number;
  size?: number;
  drag?: number;
  /** Shrapnel cools to this colour instead of fading straight out. */
  coolTo?: Color;
  /** Bias the burst along a direction (0 = spherical, 1 = a cone). */
  direction?: Vector3;
  spread?: number;
};

export function burstSparks(position: Vector3, color: Color, count: number, speed: number, options: BurstOptions = {}) {
  const drift = options.drift ?? ZERO;
  for (let i = 0; i < count; i += 1) {
    const direction = randomUnit();
    if (options.direction) direction.lerp(options.direction, options.spread ?? 0.6).normalize();
    pushSpark({
      position: position.clone(),
      velocity: direction.multiplyScalar(speed * (0.35 + Math.random() * 0.9)).add(drift),
      axis: randomUnit(),
      rotation: new Quaternion(),
      spin: 6 + Math.random() * 14,
      color: color.clone(),
      coolTo: options.coolTo ?? null,
      size: (options.size ?? 1) * (0.5 + Math.random() * 0.8),
      age: 0,
      life: (options.life ?? 0.55) * (0.6 + Math.random() * 0.7),
      drag: options.drag ?? 1.4,
    });
  }
}

/** A single mote left behind a moving thing: shot trails, bolt wakes. */
export function dropTrail(position: Vector3, color: Color, drift: Vector3 = ZERO, life = 0.24, size = 0.6) {
  pushSpark({
    position: position.clone(),
    velocity: scratchA.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(0.8).add(drift).clone(),
    axis: randomUnit(),
    rotation: new Quaternion(),
    spin: 3,
    color: color.clone(),
    coolTo: null,
    size,
    age: 0,
    life,
    drag: 0.4,
  });
}

export function spawnRing(position: Vector3, color: Color, toScale: number, life: number, drift: Vector3 = ZERO) {
  const ring = rings.find((candidate) => candidate.life < 0);
  if (!ring) return;
  ring.mesh.position.copy(position);
  ring.mesh.scale.setScalar(0.01);
  (ring.mesh.material as MeshBasicMaterial).color.set(0, 0, 0);
  ring.mesh.visible = true;
  ring.color.copy(color);
  ring.velocity.copy(drift);
  ring.age = 0;
  ring.life = life;
  ring.from = toScale * 0.14;
  ring.to = toScale;
}

export function spawnGlint(position: Vector3, color: Color, scale = 1, life = 0.18, drift: Vector3 = ZERO) {
  const glint = glints.find((candidate) => candidate.life < 0);
  if (!glint) return;
  glint.group.position.copy(position);
  glint.group.scale.setScalar(0.01);
  for (const material of glint.materials) material.color.set(0, 0, 0);
  glint.group.visible = true;
  glint.color.copy(color);
  glint.velocity.copy(drift);
  glint.age = 0;
  glint.life = life;
  glint.scale = scale;
}

/** A soft additive disc that swells and dies: muzzle flashes, detonations, far-off hits. */
export function spawnFireball(position: Vector3, color: Color, toScale: number, life: number, drift: Vector3 = ZERO) {
  const fireball = fireballs.find((candidate) => candidate.life < 0) ?? fireballs.reduce((oldest, candidate) => (candidate.age / candidate.life > oldest.age / oldest.life ? candidate : oldest));
  fireball.mesh.position.copy(position);
  fireball.mesh.scale.setScalar(0.01);
  (fireball.mesh.material as MeshBasicMaterial).color.set(0, 0, 0);
  fireball.mesh.visible = true;
  fireball.color.copy(color);
  fireball.velocity.copy(drift);
  fireball.age = 0;
  fireball.life = life;
  fireball.from = toScale * 0.25;
  fireball.to = toScale;
}

export function spawnBeam(from: Vector3, to: Vector3, color: Color, width: number, life: number, options: { bolt?: number; drift?: Vector3 } = {}) {
  const beam = beams.find((candidate) => candidate.life < 0);
  if (!beam) return;
  beam.from.copy(from);
  beam.to.copy(to);
  beam.color.copy(color);
  beam.velocity.copy(options.drift ?? ZERO);
  beam.width = width;
  beam.age = 0;
  beam.life = life;
  beam.bolt = options.bolt ?? 0;
  (beam.mesh.material as MeshBasicMaterial).color.set(0, 0, 0);
  beam.mesh.visible = true;
}

export function updateEffects(dt: number, camera: Camera) {
  if (sparkMesh) {
    let count = 0;
    for (let i = sparks.length - 1; i >= 0; i -= 1) {
      const spark = sparks[i];
      spark.age += dt;
      if (spark.age >= spark.life) {
        sparks.splice(i, 1);
        continue;
      }
      spark.velocity.multiplyScalar(Math.max(0, 1 - spark.drag * dt));
      spark.position.addScaledVector(spark.velocity, dt);
      scratchQuaternion.setFromAxisAngle(spark.axis, spark.spin * dt);
      spark.rotation.premultiply(scratchQuaternion).normalize();
      const fade = 1 - spark.age / spark.life;
      scratchScale.setScalar(spark.size * (0.3 + fade * 0.7));
      scratchMatrix.compose(spark.position, spark.rotation, scratchScale);
      sparkMesh.setMatrixAt(count, scratchMatrix);
      if (spark.coolTo) scratchColor.copy(spark.color).lerp(spark.coolTo, 1 - fade).multiplyScalar(0.25 + fade * 0.75);
      else scratchColor.copy(spark.color).multiplyScalar(fade * fade);
      sparkMesh.setColorAt(count, scratchColor);
      count += 1;
    }
    sparkMesh.count = count;
    sparkMesh.instanceMatrix.needsUpdate = true;
    if (sparkMesh.instanceColor) sparkMesh.instanceColor.needsUpdate = true;
  }

  for (const ring of rings) {
    if (ring.life < 0) continue;
    ring.age += dt;
    if (ring.age >= ring.life) {
      ring.life = -1;
      ring.mesh.visible = false;
      continue;
    }
    const progress = ring.age / ring.life;
    const eased = 1 - (1 - progress) ** 2;
    ring.mesh.position.addScaledVector(ring.velocity, dt);
    ring.mesh.scale.setScalar(ring.from + (ring.to - ring.from) * eased);
    ring.mesh.quaternion.copy(camera.quaternion);
    (ring.mesh.material as MeshBasicMaterial).color.copy(ring.color).multiplyScalar((1 - progress) ** 1.5);
  }

  for (const glint of glints) {
    if (glint.life < 0) continue;
    glint.age += dt;
    if (glint.age >= glint.life) {
      glint.life = -1;
      glint.group.visible = false;
      continue;
    }
    const progress = glint.age / glint.life;
    const envelope = Math.sin(Math.min(1, progress * 1.15) * Math.PI);
    glint.group.position.addScaledVector(glint.velocity, dt);
    glint.group.scale.setScalar(Math.max(0.01, glint.scale * envelope));
    glint.group.quaternion.copy(camera.quaternion);
    glint.group.rotateZ(glint.age * 3 + Math.PI / 4);
    for (const material of glint.materials) material.color.copy(glint.color).multiplyScalar(envelope);
  }

  for (const fireball of fireballs) {
    if (fireball.life < 0) continue;
    fireball.age += dt;
    if (fireball.age >= fireball.life) {
      fireball.life = -1;
      fireball.mesh.visible = false;
      continue;
    }
    const progress = fireball.age / fireball.life;
    const eased = 1 - (1 - progress) ** 3;
    fireball.mesh.position.addScaledVector(fireball.velocity, dt);
    fireball.mesh.scale.setScalar(fireball.from + (fireball.to - fireball.from) * eased);
    fireball.mesh.quaternion.copy(camera.quaternion);
    (fireball.mesh.material as MeshBasicMaterial).color.copy(fireball.color).multiplyScalar((1 - progress) ** 2);
  }

  for (const beam of beams) {
    if (beam.life < 0) continue;
    beam.age += dt;
    if (beam.age >= beam.life) {
      beam.life = -1;
      beam.mesh.visible = false;
      continue;
    }
    const progress = beam.age / beam.life;
    beam.from.addScaledVector(beam.velocity, dt);
    beam.to.addScaledVector(beam.velocity, dt);
    let head = beam.to;
    let tail = beam.from;
    let envelope = (1 - progress) ** 1.6;
    if (beam.bolt > 0) {
      // A bolt: a fixed-length slug running the line, bright the whole way.
      const headT = Math.min(1, progress * (1 + beam.bolt));
      const tailT = Math.max(0, headT - beam.bolt);
      head = scratchC.copy(beam.from).lerp(beam.to, headT);
      tail = scratchD.copy(beam.from).lerp(beam.to, tailT);
      envelope = Math.min(1, (1 - progress) * 6);
    }
    // Camera-facing quad along the beam axis.
    scratchA.copy(head).sub(tail).normalize();
    scratchB.copy(camera.position).sub(tail);
    scratchB.crossVectors(scratchA, scratchB).normalize().multiplyScalar(beam.width * (beam.bolt > 0 ? 1 : 0.4 + envelope * 0.6));
    const position = beam.mesh.geometry.getAttribute('position');
    position.setXYZ(0, tail.x - scratchB.x, tail.y - scratchB.y, tail.z - scratchB.z);
    position.setXYZ(1, tail.x + scratchB.x, tail.y + scratchB.y, tail.z + scratchB.z);
    position.setXYZ(2, head.x - scratchB.x, head.y - scratchB.y, head.z - scratchB.z);
    position.setXYZ(3, head.x + scratchB.x, head.y + scratchB.y, head.z + scratchB.z);
    position.needsUpdate = true;
    (beam.mesh.material as MeshBasicMaterial).color.copy(beam.color).multiplyScalar(envelope);
  }
}

export function resetEffects() {
  sparks.length = 0;
  if (sparkMesh) sparkMesh.count = 0;
  for (const ring of rings) {
    ring.life = -1;
    ring.mesh.visible = false;
  }
  for (const glint of glints) {
    glint.life = -1;
    glint.group.visible = false;
  }
  for (const fireball of fireballs) {
    fireball.life = -1;
    fireball.mesh.visible = false;
  }
  for (const beam of beams) {
    beam.life = -1;
    beam.mesh.visible = false;
  }
}

function randomUnit(): Vector3 {
  const z = Math.random() * 2 - 1;
  const angle = Math.random() * Math.PI * 2;
  const r = Math.sqrt(Math.max(0, 1 - z * z));
  return new Vector3(Math.cos(angle) * r, Math.sin(angle) * r, z);
}
