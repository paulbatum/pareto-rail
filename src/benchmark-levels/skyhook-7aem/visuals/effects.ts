import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Group,
  Line,
  LineBasicMaterial,
  Mesh,
  MeshBasicMaterial,
  OctahedronGeometry,
  RingGeometry,
  Scene,
  Vector3,
} from 'three';
import { createAdditiveBasicMaterial } from '../../../engine/visual-kit';
import { AMBER_WARNING, CERAMIC_WHITE, HAZARD_ORANGE, hdr, TUNGSTEN_WHITE } from './palette';

// Pooled, zero-allocation-per-frame transient effects for Skyhook:
// - Ceramic hull plates & orange sparks tumbling downward in the slipstream
// - Crisp shock rings on kills, stage breaks, and denied releases
// - Tracer beams & shot contrail puffs
// - Pulsing hazard-orange targeting lasers from car-attackers to the climber bow

type ParticleSlot = {
  mesh: Mesh;
  mat: MeshBasicMaterial;
  velocity: Vector3;
  spin: Vector3;
  age: number;
  life: number;
  baseScale: number;
  gravity: number;
  active: boolean;
};

type RingSlot = {
  mesh: Mesh;
  mat: MeshBasicMaterial;
  age: number;
  life: number;
  startScale: number;
  endScale: number;
  active: boolean;
};

type BeamSlot = {
  line: Line;
  mat: LineBasicMaterial;
  positions: Float32Array;
  age: number;
  life: number;
  active: boolean;
};

const MAX_PARTICLES = 140;
const MAX_RINGS = 24;
const MAX_BEAMS = 24;
const MAX_THREAT_BEAMS = 6;

const plateGeo = new BoxGeometry(0.42, 0.28, 0.08);
const sparkGeo = new OctahedronGeometry(0.14, 0);
const ringGeo = new RingGeometry(0.86, 1.0, 28);

export class SkyhookEffects {
  readonly root = new Group();
  private particles: ParticleSlot[] = [];
  private rings: RingSlot[] = [];
  private beams: BeamSlot[] = [];
  private threatBeams: Array<{ line: Line; mat: LineBasicMaterial; positions: Float32Array }> = [];
  private particleCursor = 0;
  private ringCursor = 0;
  private beamCursor = 0;

  constructor(scene: Scene) {
    this.root.userData.raildIgnoreOcclusion = true;

    for (let i = 0; i < MAX_PARTICLES; i += 1) {
      const isPlate = i % 3 === 0;
      const mat = new MeshBasicMaterial({
        color: isPlate ? CERAMIC_WHITE.clone() : HAZARD_ORANGE.clone(),
        transparent: true,
        opacity: 1,
        depthWrite: false,
      });
      const mesh = new Mesh(isPlate ? plateGeo : sparkGeo, mat);
      mesh.visible = false;
      this.root.add(mesh);
      this.particles.push({
        mesh,
        mat,
        velocity: new Vector3(),
        spin: new Vector3(),
        age: 0,
        life: 0.6,
        baseScale: 1,
        gravity: 12,
        active: false,
      });
    }

    for (let i = 0; i < MAX_RINGS; i += 1) {
      const mat = createAdditiveBasicMaterial({
        color: hdr(HAZARD_ORANGE, 1.2),
        side: DoubleSide,
        opacity: 0.9,
      });
      const mesh = new Mesh(ringGeo, mat);
      mesh.visible = false;
      this.root.add(mesh);
      this.rings.push({
        mesh,
        mat,
        age: 0,
        life: 0.35,
        startScale: 0.5,
        endScale: 3.5,
        active: false,
      });
    }

    for (let i = 0; i < MAX_BEAMS; i += 1) {
      const positions = new Float32Array(6);
      const geo = new BufferGeometry();
      geo.setAttribute('position', new BufferAttribute(positions, 3));
      const mat = new LineBasicMaterial({
        color: hdr(TUNGSTEN_WHITE, 1.35),
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      });
      const line = new Line(geo, mat);
      line.visible = false;
      line.frustumCulled = false;
      this.root.add(line);
      this.beams.push({ line, mat, positions, age: 0, life: 0.16, active: false });
    }

    for (let i = 0; i < MAX_THREAT_BEAMS; i += 1) {
      const positions = new Float32Array(6);
      const geo = new BufferGeometry();
      geo.setAttribute('position', new BufferAttribute(positions, 3));
      const mat = new LineBasicMaterial({
        color: hdr(HAZARD_ORANGE, 1.55),
        transparent: true,
        opacity: 0.75,
        depthWrite: false,
      });
      const line = new Line(geo, mat);
      line.visible = false;
      line.frustumCulled = false;
      this.root.add(line);
      this.threatBeams.push({ line, mat, positions });
    }

    scene.add(this.root);
  }

  reset() {
    for (const p of this.particles) {
      p.active = false;
      p.mesh.visible = false;
    }
    for (const r of this.rings) {
      r.active = false;
      r.mesh.visible = false;
    }
    for (const b of this.beams) {
      b.active = false;
      b.line.visible = false;
    }
    for (const t of this.threatBeams) {
      t.line.visible = false;
    }
  }

  burstDebris(origin: Vector3, count: number, primaryColor: Color, speed = 13, scale = 1.0, downDraft = 16) {
    for (let i = 0; i < count; i += 1) {
      const slot = this.particles[this.particleCursor];
      this.particleCursor = (this.particleCursor + 1) % MAX_PARTICLES;

      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const vMag = speed * (0.45 + Math.random() * 0.85);
      slot.velocity.set(
        Math.sin(phi) * Math.cos(theta) * vMag,
        Math.cos(phi) * vMag - downDraft * 0.25,
        Math.sin(phi) * Math.sin(theta) * vMag,
      );
      slot.spin.set(
        (Math.random() - 0.5) * 14,
        (Math.random() - 0.5) * 14,
        (Math.random() - 0.5) * 14,
      );
      slot.mesh.position.copy(origin);
      slot.mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      slot.baseScale = scale * (0.6 + Math.random() * 0.8);
      slot.mesh.scale.setScalar(slot.baseScale);
      slot.mat.color.copy(i % 2 === 0 ? primaryColor : (i % 3 === 0 ? CERAMIC_WHITE : AMBER_WARNING));
      slot.mat.opacity = 1;
      slot.age = 0;
      slot.life = 0.45 + Math.random() * 0.45;
      slot.gravity = downDraft;
      slot.active = true;
      slot.mesh.visible = true;
    }
  }

  dropTrail(origin: Vector3, color: Color) {
    const slot = this.particles[this.particleCursor];
    this.particleCursor = (this.particleCursor + 1) % MAX_PARTICLES;
    slot.mesh.position.copy(origin);
    slot.velocity.set((Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 1.2);
    slot.spin.set(2, 3, 2);
    slot.baseScale = 0.55;
    slot.mesh.scale.setScalar(slot.baseScale);
    slot.mat.color.copy(color);
    slot.mat.opacity = 0.72;
    slot.age = 0;
    slot.life = 0.2;
    slot.gravity = 0;
    slot.active = true;
    slot.mesh.visible = true;
  }

  spawnRing(origin: Vector3, color: Color, endScale = 3.6, life = 0.34, quaternion?: { copy: (q: any) => any }) {
    const slot = this.rings[this.ringCursor];
    this.ringCursor = (this.ringCursor + 1) % MAX_RINGS;
    slot.mesh.position.copy(origin);
    if (quaternion) slot.mesh.quaternion.copy(quaternion as any);
    slot.mat.color.copy(color);
    slot.mat.opacity = 0.92;
    slot.startScale = 0.45;
    slot.endScale = endScale;
    slot.mesh.scale.setScalar(slot.startScale);
    slot.age = 0;
    slot.life = life;
    slot.active = true;
    slot.mesh.visible = true;
  }

  spawnBeam(from: Vector3, to: Vector3, color: Color, life = 0.14) {
    const slot = this.beams[this.beamCursor];
    this.beamCursor = (this.beamCursor + 1) % MAX_BEAMS;
    slot.positions[0] = from.x;
    slot.positions[1] = from.y;
    slot.positions[2] = from.z;
    slot.positions[3] = to.x;
    slot.positions[4] = to.y;
    slot.positions[5] = to.z;
    slot.line.geometry.attributes.position.needsUpdate = true;
    slot.mat.color.copy(color);
    slot.mat.opacity = 0.9;
    slot.age = 0;
    slot.life = life;
    slot.active = true;
    slot.line.visible = true;
  }

  updateThreatBeams(origins: Vector3[], carBow: Vector3, elapsed: number) {
    const pulse = 0.45 + 0.55 * Math.abs(Math.sin(elapsed * 18));
    for (let i = 0; i < MAX_THREAT_BEAMS; i += 1) {
      const slot = this.threatBeams[i];
      if (i < origins.length) {
        const from = origins[i];
        slot.positions[0] = from.x;
        slot.positions[1] = from.y;
        slot.positions[2] = from.z;
        slot.positions[3] = carBow.x;
        slot.positions[4] = carBow.y + 0.2;
        slot.positions[5] = carBow.z;
        slot.line.geometry.attributes.position.needsUpdate = true;
        slot.mat.opacity = 0.35 + pulse * 0.55;
        slot.line.visible = true;
      } else {
        slot.line.visible = false;
      }
    }
  }

  update(dt: number, cameraQuaternion: any) {
    for (const p of this.particles) {
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      const t = p.age / p.life;
      p.velocity.y -= p.gravity * dt;
      p.mesh.position.addScaledVector(p.velocity, dt);
      p.mesh.rotation.x += p.spin.x * dt;
      p.mesh.rotation.y += p.spin.y * dt;
      p.mesh.rotation.z += p.spin.z * dt;
      p.mesh.scale.setScalar(p.baseScale * (1 - t * 0.72));
      p.mat.opacity = 1 - t;
    }

    for (const r of this.rings) {
      if (!r.active) continue;
      r.age += dt;
      if (r.age >= r.life) {
        r.active = false;
        r.mesh.visible = false;
        continue;
      }
      const t = r.age / r.life;
      const ease = 1 - (1 - t) * (1 - t);
      r.mesh.scale.setScalar(r.startScale + (r.endScale - r.startScale) * ease);
      r.mesh.quaternion.copy(cameraQuaternion);
      r.mat.opacity = (1 - t) * 0.9;
    }

    for (const b of this.beams) {
      if (!b.active) continue;
      b.age += dt;
      if (b.age >= b.life) {
        b.active = false;
        b.line.visible = false;
        continue;
      }
      b.mat.opacity = (1 - b.age / b.life) * 0.85;
    }
  }

  dispose(scene: Scene) {
    scene.remove(this.root);
    for (const p of this.particles) p.mat.dispose();
    for (const r of this.rings) r.mat.dispose();
    for (const b of this.beams) {
      b.line.geometry.dispose();
      b.mat.dispose();
    }
    for (const t of this.threatBeams) {
      t.line.geometry.dispose();
      t.mat.dispose();
    }
  }
}
