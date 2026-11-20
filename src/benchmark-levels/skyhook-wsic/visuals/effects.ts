import {
  BoxGeometry,
  BufferGeometry,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PlaneGeometry,
  Quaternion,
  RingGeometry,
  Vector3,
} from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import { attribute, float, uv, vec3 } from 'three/tsl';
import type { Rng } from '../../../engine/rng';

// Leaf: pooled transient effects, simulated in rig space (the group follows
// the camera, so nothing here is dragged away by the climb). Capacities are
// fixed, so a long run never grows the scene. `air` (1 sea level → 0 vacuum)
// is the one physical input: with air, sparks drag and get swept down the
// slipstream and smoke exists; without it, everything just keeps going.

const HIDDEN = new Matrix4().makeScale(0, 0, 0);

type Particle = {
  active: boolean;
  position: Vector3;
  velocity: Vector3;
  age: number;
  life: number;
  size: number;
  spin: number;
  angle: number;
  color: Color;
  drag: number;
};

export type EffectsEnvironment = {
  air: number;
  /** Climb speed in m/s; the slipstream in thick air. */
  climbSpeed: number;
  facing: Quaternion;
};

export type RingOptions = { color: Color; from: number; to: number; life: number; opacity?: number; thickness?: number };

export function createEffects(rng: Rng, capacities: { sparks: number; debris: number; smoke: number; rings: number; glints: number }) {
  const group = new Group();
  group.name = 'effects';
  group.userData.raildIgnoreOcclusion = true;

  const matrix = new Matrix4();
  const quaternion = new Quaternion();
  const roll = new Quaternion();
  const scale = new Vector3();
  const zAxis = new Vector3(0, 0, 1);
  const axis = new Vector3();

  function makeParticles(count: number): Particle[] {
    return Array.from({ length: count }, () => ({
      active: false,
      position: new Vector3(),
      velocity: new Vector3(),
      age: 0,
      life: 1,
      size: 1,
      spin: 0,
      angle: 0,
      color: new Color(),
      drag: 0,
    }));
  }

  function claim(pool: Particle[], cursor: { value: number }) {
    const particle = pool[cursor.value];
    cursor.value = (cursor.value + 1) % pool.length;
    particle.active = true;
    particle.age = 0;
    return particle;
  }

  // ---- sparks: hot diamonds ---------------------------------------------------------
  const sparkMesh = new InstancedMesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ side: DoubleSide, fog: false }), capacities.sparks);
  sparkMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  sparkMesh.frustumCulled = false;
  const sparks = makeParticles(capacities.sparks);
  const sparkCursor = { value: 0 };
  const black = new Color(0, 0, 0);
  for (let i = 0; i < capacities.sparks; i += 1) {
    sparkMesh.setMatrixAt(i, HIDDEN);
    sparkMesh.setColorAt(i, black);
  }

  // ---- debris: tumbling plate fragments ------------------------------------------------
  const debrisMesh = new InstancedMesh(new BoxGeometry(1, 0.35, 0.7), new MeshLambertMaterial({ flatShading: true }), capacities.debris);
  debrisMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  debrisMesh.frustumCulled = false;
  const debris = makeParticles(capacities.debris);
  const debrisCursor = { value: 0 };
  for (let i = 0; i < capacities.debris; i += 1) {
    debrisMesh.setMatrixAt(i, HIDDEN);
    debrisMesh.setColorAt(i, black);
  }

  // ---- smoke: soft dark puffs, air only ---------------------------------------------------
  const smokeMaterial = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide });
  const centered = uv().sub(0.5).mul(2);
  const smokeFade = attribute<'float'>('fade', 'float');
  smokeMaterial.colorNode = vec3(attribute<'vec3'>('tint', 'vec3'));
  smokeMaterial.opacityNode = float(1).sub(centered.length()).clamp(0, 1).pow(1.5).mul(smokeFade);
  const smokeMesh = new InstancedMesh(new PlaneGeometry(1, 1), smokeMaterial, capacities.smoke);
  const smokeFades = new Float32Array(capacities.smoke);
  const smokeTints = new Float32Array(capacities.smoke * 3);
  const fadeAttribute = new InstancedBufferAttribute(smokeFades, 1);
  const tintAttribute = new InstancedBufferAttribute(smokeTints, 3);
  fadeAttribute.setUsage(DynamicDrawUsage);
  tintAttribute.setUsage(DynamicDrawUsage);
  smokeMesh.geometry.setAttribute('fade', fadeAttribute);
  smokeMesh.geometry.setAttribute('tint', tintAttribute);
  smokeMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  smokeMesh.frustumCulled = false;
  const smoke = makeParticles(capacities.smoke);
  const smokeCursor = { value: 0 };
  for (let i = 0; i < capacities.smoke; i += 1) smokeMesh.setMatrixAt(i, HIDDEN);

  // ---- rings and glints: individual pooled meshes --------------------------------------------
  type Ring = { mesh: Mesh; material: MeshBasicMaterial; active: boolean; age: number; life: number; from: number; to: number; opacity: number };
  const ringGeometry = new RingGeometry(0.9, 1, 40);
  const thickRingGeometry = new RingGeometry(0.74, 1, 40);
  const rings: Ring[] = Array.from({ length: capacities.rings }, () => {
    const material = new MeshBasicMaterial({ transparent: true, depthWrite: false, side: DoubleSide, fog: false });
    const mesh = new Mesh(ringGeometry, material);
    mesh.visible = false;
    group.add(mesh);
    return { mesh, material, active: false, age: 0, life: 1, from: 1, to: 2, opacity: 1 };
  });
  let ringCursor = 0;

  type Glint = { mesh: Mesh; material: MeshBasicMaterial; active: boolean; age: number; life: number; size: number };
  const glintGeometry = new BufferGeometry();
  // A four-point star: two thin crossed diamonds.
  glintGeometry.setAttribute('position', new Float32BufferAttribute([
    -1, 0, 0, 0, -0.09, 0, 1, 0, 0,
    -1, 0, 0, 1, 0, 0, 0, 0.09, 0,
    0, -1, 0, 0.09, 0, 0, 0, 1, 0,
    0, -1, 0, 0, 1, 0, -0.09, 0, 0,
  ], 3));
  const glints: Glint[] = Array.from({ length: capacities.glints }, () => {
    const material = new MeshBasicMaterial({ transparent: true, depthWrite: false, side: DoubleSide, fog: false });
    const mesh = new Mesh(glintGeometry, material);
    mesh.visible = false;
    group.add(mesh);
    return { mesh, material, active: false, age: 0, life: 1, size: 1 };
  });
  let glintCursor = 0;

  group.add(sparkMesh, debrisMesh, smokeMesh);

  // ---- spawners (positions are rig-relative) ----------------------------------------------------

  function burstSparks(at: Vector3, color: Color, count: number, speed: number, life = 0.5, size = 0.16, bias?: Vector3) {
    for (let i = 0; i < count; i += 1) {
      const p = claim(sparks, sparkCursor);
      p.position.copy(at);
      p.velocity.set(rng() * 2 - 1, rng() * 2 - 1, rng() * 2 - 1).normalize().multiplyScalar(speed * (0.35 + rng() * 0.65));
      if (bias) p.velocity.add(bias);
      p.life = life * (0.6 + rng() * 0.6);
      p.size = size * (0.6 + rng() * 0.8);
      p.color.copy(color);
      p.angle = rng() * Math.PI;
      p.spin = 0;
      p.drag = 1.6;
    }
  }

  function burstDebris(at: Vector3, colorsToUse: Color[], count: number, speed: number, size = 0.5, life = 1.6, bias?: Vector3) {
    for (let i = 0; i < count; i += 1) {
      const p = claim(debris, debrisCursor);
      p.position.copy(at);
      p.velocity.set(rng() * 2 - 1, rng() * 2 - 1, rng() * 2 - 1).normalize().multiplyScalar(speed * (0.4 + rng() * 0.6));
      if (bias) p.velocity.add(bias);
      p.life = life * (0.7 + rng() * 0.6);
      p.size = size * (0.5 + rng());
      p.color.copy(colorsToUse[Math.floor(rng() * colorsToUse.length)]);
      p.angle = rng() * Math.PI * 2;
      p.spin = (rng() * 2 - 1) * 9;
      p.drag = 0.5;
    }
  }

  function puffSmoke(at: Vector3, tint: Color, size: number, life: number, drift?: Vector3) {
    const p = claim(smoke, smokeCursor);
    p.position.copy(at);
    p.velocity.set((rng() - 0.5) * 1.2, (rng() - 0.5) * 1.2, (rng() - 0.5) * 1.2);
    if (drift) p.velocity.add(drift);
    p.life = life;
    p.size = size;
    p.color.copy(tint);
    p.angle = rng() * Math.PI * 2;
    p.spin = 0;
    p.drag = 0.8;
  }

  function spawnRing(at: Vector3, options: RingOptions) {
    const ring = rings[ringCursor];
    ringCursor = (ringCursor + 1) % rings.length;
    ring.active = true;
    ring.age = 0;
    ring.life = options.life;
    ring.from = options.from;
    ring.to = options.to;
    ring.opacity = options.opacity ?? 1;
    ring.mesh.geometry = options.thickness === 1 ? thickRingGeometry : ringGeometry;
    ring.material.color.copy(options.color);
    ring.mesh.position.copy(at);
    ring.mesh.visible = true;
  }

  function spawnGlint(at: Vector3, color: Color, size: number, life: number) {
    const glint = glints[glintCursor];
    glintCursor = (glintCursor + 1) % glints.length;
    glint.active = true;
    glint.age = 0;
    glint.life = life;
    glint.size = size;
    glint.material.color.copy(color);
    glint.mesh.position.copy(at);
    glint.mesh.visible = true;
  }

  // ---- update ---------------------------------------------------------------------------------

  function update(dt: number, environment: EffectsEnvironment) {
    const { air, climbSpeed, facing } = environment;
    // Slipstream: in air, loose things get swept down (+z) toward the climb speed.
    const sweep = air * climbSpeed;

    for (let i = 0; i < sparks.length; i += 1) {
      const p = sparks[i];
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        sparkMesh.setMatrixAt(i, HIDDEN);
        continue;
      }
      const drag = Math.exp(-p.drag * air * 2.2 * dt);
      p.velocity.multiplyScalar(drag);
      p.velocity.z += (sweep * 0.5 - p.velocity.z) * Math.min(1, air * 2.5 * dt);
      p.position.addScaledVector(p.velocity, dt);
      const t = p.age / p.life;
      roll.setFromAxisAngle(zAxis, p.angle + Math.PI / 4);
      quaternion.copy(facing).multiply(roll);
      scale.setScalar(p.size * (1 - t * 0.7));
      matrix.compose(p.position, quaternion, scale);
      sparkMesh.setMatrixAt(i, matrix);
      const cool = 1 - t * t;
      sparkMesh.setColorAt(i, black.copy(p.color).multiplyScalar(cool));
    }
    black.setRGB(0, 0, 0);
    sparkMesh.instanceMatrix.needsUpdate = true;
    if (sparkMesh.instanceColor) sparkMesh.instanceColor.needsUpdate = true;

    for (let i = 0; i < debris.length; i += 1) {
      const p = debris[i];
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        debrisMesh.setMatrixAt(i, HIDDEN);
        continue;
      }
      p.velocity.multiplyScalar(Math.exp(-p.drag * air * dt));
      p.velocity.z += (sweep - p.velocity.z) * Math.min(1, air * 1.8 * dt);
      p.position.addScaledVector(p.velocity, dt);
      p.angle += p.spin * dt;
      axis.set(Math.sin(i * 1.7), Math.cos(i * 2.3), Math.sin(i * 0.9 + 1)).normalize();
      quaternion.setFromAxisAngle(axis, p.angle);
      const t = p.age / p.life;
      scale.setScalar(p.size * Math.min(1, (1 - t) * 4));
      matrix.compose(p.position, quaternion, scale);
      debrisMesh.setMatrixAt(i, matrix);
      debrisMesh.setColorAt(i, p.color);
    }
    debrisMesh.instanceMatrix.needsUpdate = true;
    if (debrisMesh.instanceColor) debrisMesh.instanceColor.needsUpdate = true;

    for (let i = 0; i < smoke.length; i += 1) {
      const p = smoke[i];
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        smokeMesh.setMatrixAt(i, HIDDEN);
        smokeFades[i] = 0;
        continue;
      }
      p.velocity.z += (sweep * 0.8 - p.velocity.z) * Math.min(1, 2.4 * dt);
      p.position.addScaledVector(p.velocity, dt);
      const t = p.age / p.life;
      scale.setScalar(p.size * (0.5 + t * 1.6));
      matrix.compose(p.position, facing, scale);
      smokeMesh.setMatrixAt(i, matrix);
      smokeFades[i] = Math.min(1, t * 8) * (1 - t) * 0.75 * Math.min(1, air * 2.5);
      smokeTints[i * 3] = p.color.r;
      smokeTints[i * 3 + 1] = p.color.g;
      smokeTints[i * 3 + 2] = p.color.b;
    }
    smokeMesh.instanceMatrix.needsUpdate = true;
    fadeAttribute.needsUpdate = true;
    tintAttribute.needsUpdate = true;

    for (const ring of rings) {
      if (!ring.active) continue;
      ring.age += dt;
      if (ring.age >= ring.life) {
        ring.active = false;
        ring.mesh.visible = false;
        continue;
      }
      const t = ring.age / ring.life;
      const eased = 1 - (1 - t) ** 3;
      ring.mesh.scale.setScalar(ring.from + (ring.to - ring.from) * eased);
      ring.mesh.quaternion.copy(facing);
      ring.material.opacity = ring.opacity * (1 - t) ** 1.5;
    }

    for (const glint of glints) {
      if (!glint.active) continue;
      glint.age += dt;
      if (glint.age >= glint.life) {
        glint.active = false;
        glint.mesh.visible = false;
        continue;
      }
      const t = glint.age / glint.life;
      glint.mesh.scale.setScalar(glint.size * (0.4 + Math.sin(t * Math.PI) * 0.9));
      glint.mesh.quaternion.copy(facing);
      glint.mesh.rotateZ(t * 0.6);
      glint.material.opacity = 1 - t * t;
    }
  }

  function reset() {
    for (let i = 0; i < sparks.length; i += 1) {
      sparks[i].active = false;
      sparkMesh.setMatrixAt(i, HIDDEN);
    }
    for (let i = 0; i < debris.length; i += 1) {
      debris[i].active = false;
      debrisMesh.setMatrixAt(i, HIDDEN);
    }
    for (let i = 0; i < smoke.length; i += 1) {
      smoke[i].active = false;
      smokeMesh.setMatrixAt(i, HIDDEN);
      smokeFades[i] = 0;
    }
    for (const ring of rings) {
      ring.active = false;
      ring.mesh.visible = false;
    }
    for (const glint of glints) {
      glint.active = false;
      glint.mesh.visible = false;
    }
    sparkMesh.instanceMatrix.needsUpdate = true;
    debrisMesh.instanceMatrix.needsUpdate = true;
    smokeMesh.instanceMatrix.needsUpdate = true;
    fadeAttribute.needsUpdate = true;
  }

  return { group, burstSparks, burstDebris, puffSmoke, spawnRing, spawnGlint, update, reset };
}

export type Effects = ReturnType<typeof createEffects>;

/** A jagged lightning ribbon between two rig-space points; rebuilt in place per strike. */
export function createLightningBolt(segments: number) {
  const positions = new Float32Array(segments * 6 * 3);
  const geometry = new BufferGeometry();
  const attributeRef = new Float32BufferAttribute(positions, 3);
  attributeRef.setUsage(DynamicDrawUsage);
  geometry.setAttribute('position', attributeRef);
  const material = new MeshBasicMaterial({ transparent: true, depthWrite: false, side: DoubleSide, fog: false });
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.userData.raildIgnoreOcclusion = true;

  const a = new Vector3();
  const b = new Vector3();

  function strike(rng: Rng, from: Vector3, to: Vector3, width: number, jitter: number) {
    let px = from.x;
    let py = from.y;
    let pz = from.z;
    for (let i = 0; i < segments; i += 1) {
      const t = (i + 1) / segments;
      a.copy(from).lerp(to, t);
      if (i < segments - 1) {
        a.x += (rng() - 0.5) * jitter;
        a.y += (rng() - 0.5) * jitter * 0.4;
        a.z += (rng() - 0.5) * jitter * 0.3;
      }
      b.set(px, py, pz);
      const w = width * (1 - t * 0.6);
      const o = i * 18;
      // Two triangles forming a quad widened along x.
      positions.set([b.x - w, b.y, b.z, b.x + w, b.y, b.z, a.x + w, a.y, a.z, b.x - w, b.y, b.z, a.x + w, a.y, a.z, a.x - w, a.y, a.z], o);
      px = a.x;
      py = a.y;
      pz = a.z;
    }
    attributeRef.needsUpdate = true;
  }

  return { mesh, material, strike };
}
