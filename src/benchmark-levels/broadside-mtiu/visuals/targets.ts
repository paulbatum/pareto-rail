import {
  BoxGeometry, BufferGeometry, Color, CylinderGeometry, DoubleSide, ExtrudeGeometry, Float32BufferAttribute, Group,
  Mesh, MeshBasicMaterial, OctahedronGeometry, RingGeometry, Shape, TorusGeometry,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { glyphOnCells } from '../../../engine/glyphs';
import { crimson, frost, gold, hot, ice, ink, solid } from './palette';

type Point = [number, number];

export function createTargetModels() {
  const body = new MeshBasicMaterial({ vertexColors: true, side: DoubleSide });
  const meshes: Mesh[] = [];
  const cache = new Map<string, Group>();

  class Model {
    private readonly geometry: BufferGeometry[] = [];

    box(x: number, y: number, z: number, w: number, h: number, d: number, color: number, boost = 1) {
      this.part(new BoxGeometry(w, h, d).translate(x, y, z), color, boost);
    }

    crystal(x: number, y: number, z: number, w: number, h: number, d: number, color: number, boost = 1) {
      this.part(new OctahedronGeometry(1).scale(w, h, d).translate(x, y, z), color, boost);
    }

    barrel(x: number, y: number, z: number, radius: number, length: number, color: number, boost = 1) {
      this.part(new CylinderGeometry(radius * 0.76, radius, length, 8)
        .rotateX(Math.PI / 2).translate(x, y, z), color, boost);
    }

    ring(x: number, y: number, z: number, radius: number, thickness: number, color: number, sides = 6, boost = 1) {
      this.part(new TorusGeometry(radius, thickness, 5, sides).translate(x, y, z), color, boost);
    }

    plate(points: Point[], z: number, depth: number, color: number, boost = 1) {
      const shape = new Shape();
      points.forEach(([x, y], index) => index === 0 ? shape.moveTo(x, y) : shape.lineTo(x, y));
      shape.closePath();
      this.part(new ExtrudeGeometry(shape, { depth, bevelEnabled: false }).translate(0, 0, z), color, boost);
    }

    finish() {
      const merged = mergeGeometries(this.geometry);
      for (const part of this.geometry) part.dispose();
      const mesh = new Mesh(merged, body);
      meshes.push(mesh);
      return mesh;
    }

    private part(input: BufferGeometry, color: number, boost: number) {
      const part = input.index ? input.toNonIndexed() : input;
      if (part !== input) input.dispose();
      part.deleteAttribute('uv');
      const tint = new Color(color).multiplyScalar(boost);
      const colors: number[] = [];
      const normals = part.attributes.normal;
      for (let i = 0; i < normals.count; i++) {
        const shade = boost > 1 ? 1 : 0.78 + normals.getZ(i) * 0.15 + normals.getY(i) * 0.07;
        colors.push(tint.r * shade, tint.g * shade, tint.b * shade);
      }
      part.setAttribute('color', new Float32BufferAttribute(colors, 3));
      this.geometry.push(part);
    }
  }

  function buildTarget(kind: string, letter?: string) {
    const fuselage = new Model();
    const detail = new Group();
    const base = 0x482940;
    const armor = 0x78516b;
    const seam = 0x927187;
    let radius = 1.65;
    if (letter) {
      radius = 0.91;
      fuselage.plate([[-0.73,-0.80],[-0.54,-1.10],[0.55,-1.10],[0.74,-0.90],[0.74,0.88],[0.54,1.1],[-0.55,1.1],[-0.74,0.87]], -0.11, 0.18, 0x192036);
      for (const sign of [-1, 1]) {
        fuselage.box(sign * 0.73, 0, 0.02, 0.063, 1.52, 0.08, 0x4e889e);
        fuselage.box(sign * 0.65, sign * 0.83, 0.092, 0.10, 0.19, 0.06, ice, 1.32);
      }
      for (const { x, y } of glyphOnCells(letter)) {
        const px = (x - 2) * 0.208;
        const py = (3 - y) * 0.239;
        fuselage.box(px, py, 0.11, 0.181, 0.211, 0.09, frost, 1.31);
      }
      fuselage.box(0, -0.97, 0.06, 0.43, 0.038, 0.055, ice, 1.45);
    } else if (kind === 'needle') {
      radius = 1.63;
      fuselage.plate([[-1.66,-0.33],[-0.46,0.62],[0,0.92],[0.46,0.62],[1.66,-0.33],[1.52,-0.56],[0.39,-0.22],[0,-0.43],[-0.39,-0.22],[-1.52,-0.56]], -0.59, 0.4, base);
      for (const s of [-1, 1]) {
        fuselage.plate([[s * 0.41,0.51],[s * 1.49,-0.32],[s * 1.27,-0.25],[s * 0.61,0.32]], -0.16, 0.08, armor);
        fuselage.plate([[s * 0.81,0.1],[s * 1.54,-0.39],[s * 1.32,-0.41],[s * 0.76,-0.02]], -0.048, 0.03, hot, 1.6);
        fuselage.barrel(s * 0.44, -0.17, -0.26, 0.19, 1.18, armor);
        fuselage.barrel(s * 0.44, -0.17, 0.38, 0.094, 0.2, crimson, 2);
      }
      fuselage.crystal(0, 0.17, 0.09, 0.37, 0.54, 0.74, seam);
      fuselage.crystal(0, 0.23, 0.66, 0.17, 0.25, 0.21, gold, 1.74);
    } else if (kind === 'specter') {
      radius = 1.58;
      for (const s of [-1, 1]) {
        fuselage.plate([[s * 0.24,-0.39],[s * 0.78,-1.02],[s * 1.42,-0.81],[s * 1.55,0.20],[s * 0.72,1.01],[s * 0.94,0.15],[s * 1.02,-0.34],[s * 0.70,-0.58]], -0.27, 0.47, armor);
        fuselage.plate([[s * 0.73,0.95],[s * 1.56,0.19],[s * 1.45,0.01],[s * 1.32,0.18]], 0.19, 0.065, hot, 1.55);
        fuselage.barrel(s * 1.24, -0.58, -0.05, 0.24, 0.79, base);
        fuselage.crystal(s * 1.22, -0.55, 0.42, 0.11, 0.28, 0.22, crimson, 2.15);
      }
      fuselage.ring(0, 0, 0.19, 0.55, 0.10, seam, 8);
      fuselage.ring(0, 0, 0.29, 0.35, 0.059, hot, 8, 1.55);
      fuselage.crystal(0, 0, 0.40, 0.26, 0.26, 0.39, gold, 1.7);
    } else if (kind === 'bomber') {
      radius = 1.91;
      fuselage.box(0, 0, 0, 1.55, 1.17, 1.31, base);
      fuselage.plate([[-0.88,-0.32],[-0.58,0.69],[0.58,0.69],[0.88,-0.32],[0.62,-0.76],[-0.62,-0.76]], 0.35, 0.37, armor);
      for (const s of [-1, 1]) {
        fuselage.plate([[s * 0.66,-0.51],[s * 1.98,-0.27],[s * 1.68,0.54],[s * 1.13,0.8],[s * 0.68,0.47]], -0.37, 0.85, base);
        fuselage.barrel(s * 1.32, 0.15, 0.08, 0.37, 1.42, armor);
        fuselage.barrel(s * 1.32, 0.15, 0.78, 0.25, 0.13, hot, 1.8);
        fuselage.box(s * 1.36, -0.56, 0.26, 0.53, 0.12, 0.70, crimson, 1.67);
      }
      fuselage.box(0, 0.25, 0.74, 1.16, 0.14, 0.18, gold, 1.8);
      fuselage.ring(0, -0.25, 0.75, 0.25, 0.052, crimson, 4, 1.7);
    } else if (kind === 'turret') {
      radius = 2.1;
      fuselage.ring(0, 0, 0, 1.42, 0.29, armor, 8);
      fuselage.crystal(0, 0, 0.1, 1.31, 1.12, 1.2, base);
      for (const s of [-1, 1]) {
        fuselage.barrel(s * 1.17, 0.3, 0.27, 0.39, 2.32, seam);
        fuselage.barrel(s * 1.17, 0.3, 1.49, 0.22, 0.14, crimson, 2);
        fuselage.box(s * 1.25, -0.76, 0.02, 0.88, 0.53, 1.19, armor);
      }
      fuselage.crystal(0, 0, 1.01, 0.48, 0.38, 0.42, gold, 1.9);
    } else if (kind === 'generator' || kind === 'reactor') {
      const reactor = kind === 'reactor';
      radius = reactor ? 2.45 : 2.8;
      const frame = reactor ? 2.05 : 2.38;
      const chroma = reactor ? gold : hot;
      fuselage.ring(0, 0, -0.34, frame, 0.22, base, reactor ? 4 : 8);
      for (const s of [-1, 1]) {
        fuselage.plate([[s * frame,-0.93],[s * (frame - 0.53),-1.23],[s * (frame - 0.75),1.63],[s * (frame - 0.22),2.24],[s * frame,1.64]], -0.6, 1.1, armor);
        fuselage.box(s * (frame - 0.42), 0.38, 0.54, 0.12, 1.38, 0.18, chroma, 1.65);
      }
      fuselage.box(0, -1.59, -0.18, frame * 1.5, 0.59, 1.31, seam);
      const core = new Model();
      core.crystal(0, 0.15, 0.62, 0.69, 1.33, 0.68, chroma, 2.15);
      core.crystal(0, 0.17, 1.06, 0.28, 0.90, 0.36, 0xffe9c4, 1.7);
      core.ring(0, 0.15, 0.78, 1.23, 0.076, reactor ? crimson : hot, reactor ? 4 : 6, 1.52);
      const light = core.finish();
      light.name = 'core-light';
      detail.add(light);
    } else {
      radius = 1.00;
      fuselage.crystal(0, 0, 0.1, 0.38, 0.47, 1.18, crimson, 2);
      fuselage.crystal(0, 0, 0.61, 0.12, 0.18, 0.81, 0xffd3bd, 2.75);
      fuselage.ring(0, 0, 0, 0.71, 0.058, hot, 4, 1.7);
      fuselage.ring(0, 0, -0.63, 0.38, 0.05, crimson, 4, 1.92);
    }

    const group = new Group();
    group.add(fuselage.finish(), detail);
    const lock = brackets(radius, ice);
    const denied = brackets(radius, gold);
    lock.name = 'lock';
    denied.name = 'denied';
    lock.visible = denied.visible = false;
    group.add(lock, denied);
    group.userData.radius = radius;
    return group;
  }

  function brackets(radius: number, color: number) {
    const pattern = new Model();
    for (const s of [-1, 1]) {
      for (const t of [-1, 1]) {
        pattern.box(s * radius, t * radius * 0.73, 1.45, radius * 0.31, radius * 0.038, 0.034, color, 1.55);
        pattern.box(s * radius * 1.145, t * radius * 0.62, 1.45, radius * 0.04, radius * 0.24, 0.034, color, 1.55);
      }
    }
    return pattern.finish();
  }

  function createEnemyMesh(kind: string, letter?: string) {
    const key = letter ?? kind;
    let prototype = cache.get(key);
    if (!prototype) {
      prototype = buildTarget(kind, letter);
      cache.set(key, prototype);
    }
    return prototype.clone(true);
  }

  const projectile = new Model();
  projectile.crystal(0, 0, -1.21, 0.099, 0.099, 1.77, ice, 2.55);
  projectile.crystal(0, 0, -0.62, 0.044, 0.044, 1.16, frost, 3.45);
  const tracer = projectile.finish();

  function createReticle() {
    const reticle = new Group();
    for (const active of [false, true]) {
      const model = new Model();
      const r = active ? 0.45 : 0.34;
      const chroma = active ? ice : frost;
      for (const s of [-1, 1]) {
        model.box(s * r, 0, 0, 0.21, 0.057, 0.03, ink);
        model.box(s * r, 0, 0.018, 0.17, 0.025, 0.03, chroma, 1.28);
        model.box(0, s * r, 0, 0.057, 0.14, 0.03, ink);
        model.box(0, s * r, 0.018, 0.025, 0.125, 0.03, chroma, 1.28);
      }
      model.crystal(0, 0, 0.02, 0.034, 0.034, 0.021, chroma, 1.26);
      const main = model.finish();
      main.name = active ? 'armed' : 'standby';
      reticle.add(main);
    }
    const pips = new Group();
    pips.name = 'pips';
    const dark = solid(0x365761);
    const bright = solid(ice, 1.55);
    for (let i = 0; i < 6; i++) {
      const geometry = new RingGeometry(0, 0.041, 4);
      const slot = new Mesh(geometry, dark);
      const fill = new Mesh(geometry, bright);
      slot.position.set((i - 2.5) * 0.14, -0.65, 0);
      fill.position.z = 0.014;
      fill.visible = false;
      slot.add(fill);
      pips.add(slot);
      meshes.push(slot, fill);
    }
    reticle.add(pips);
    reticle.traverse((child) => {
      if (!(child instanceof Mesh)) return;
      child.frustumCulled = false;
      child.renderOrder = 20;
    });
    return reticle;
  }

  return {
    createEnemyMesh,
    createProjectileMesh: () => tracer.clone(),
    createReticle,
    setReticleActive(reticle: Group, active: boolean, count: number) {
      reticle.children[0].visible = !active;
      reticle.children[1].visible = active;
      const pips = reticle.children[2];
      pips.visible = active;
      pips.children.forEach((pip, i) => { pip.children[0].visible = i < count; });
    },
    dispose() {
      const geometries = new Set(meshes.map((mesh) => mesh.geometry));
      const materials = new Set(meshes.map((mesh) => mesh.material as MeshBasicMaterial));
      for (const geometry of geometries) geometry.dispose();
      for (const material of materials) material.dispose();
    },
  };
}
