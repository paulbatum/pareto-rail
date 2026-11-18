import {
  AdditiveBlending, BackSide, Color, DoubleSide, FogExp2, Group, InstancedMesh, MathUtils, Mesh,
  MeshBasicMaterial, Object3D, OctahedronGeometry, SphereGeometry, Vector3,
  type Scene,
} from 'three';
import { mulberry32 } from '../../../engine/rng';
import { BELL_RADIUS, CROWN, STRANDS, strandPoint } from '../animal';
import { BROODS, PULLBACK_END, broodPoint, pullbackStart, type ReefState } from '../gameplay';
import { MARKERS } from '../timing';
import { batchMeshes, disposeObject3D, filament, surface } from './geometry';
import { palette } from './palette';

const TAU = Math.PI * 2;
const PETALS = 18;
const translucent = { transparent: true, depthWrite: false, side: DoubleSide, forceSinglePass: true } as const;
const MINT = new Color(palette.mint);
const GOLD = new Color(palette.pollen);
const SUN = new Vector3(-0.32, 0.87, -0.36).normalize();

function sky() {
  const geometry = new SphereGeometry(330, 88, 64);
  const positions = geometry.getAttribute('position');
  const shades = new Float32Array(positions.count * 3);
  const deep = new Color(palette.abyss);
  const water = new Color(palette.water);
  const light = new Color(palette.shallows);
  const sun = new Color(palette.sun);
  const direction = new Vector3();
  const color = new Color();
  for (let i = 0; i < positions.count; i++) {
    direction.fromBufferAttribute(positions, i).normalize();
    const height = MathUtils.smoothstep(direction.y, -0.43, 0.74);
    const slope = Math.max(0, direction.dot(SUN));
    const ripples = Math.sin(direction.x * 111 + Math.sin(direction.z * 92) * 2.6)
      * Math.sin(direction.z * 84 + Math.sin(direction.x * 77) * 2.3);
    color.copy(deep).lerp(water, height)
      .lerp(light, slope ** 5 * (0.60 + ripples * 0.09))
      .lerp(sun, slope ** 94 * 0.76);
    color.toArray(shades, i * 3);
  }
  const attribute = geometry.getAttribute('position').clone();
  attribute.array.set(shades);
  geometry.setAttribute('color', attribute);
  const mesh = new Mesh(geometry, new MeshBasicMaterial({ vertexColors: true, side: BackSide, fog: false, depthWrite: false }));
  mesh.position.y = -31;
  mesh.renderOrder = -10;
  return mesh;
}

function lightShafts() {
  const group = new Group();
  const rng = mulberry32(6811);
  const color = new Color(0x91d4ad);
  const material = new MeshBasicMaterial({ ...translucent, vertexColors: true, blending: AdditiveBlending, fog: false });
  for (let i = 0; i < 18; i++) {
    const x = rng() * 122 - 69;
    const z = rng() * 150 - 120;
    const width = rng() * 9 + 3;
    const lean = rng() * 18 + 24;
    const strength = rng() * 0.043 + 0.018;
    const geometry = surface(8, 16,
      (u, v) => [x + v * lean + (u - 0.5) * width * (0.5 + v), 66 - v * 174, z + v * 20],
      (u, v) => [color.r, color.g, color.b, Math.sin(u * Math.PI) ** 2 * Math.sin(v * Math.PI) * strength],
    );
    const mesh = new Mesh(geometry, material);
    mesh.renderOrder = -3;
    group.add(mesh);
  }
  const beam = batchMeshes(group.children.slice() as Mesh[])[0];
  beam.renderOrder = -3;
  group.add(beam);
  return group;
}

function bellPoint(u: number, v: number, lift = 0) {
  const a = u * TAU;
  const pleat = Math.cos(a * PETALS) * (0.32 + 0.68 * v);
  const radius = Math.sin(v * Math.PI / 2) * (BELL_RADIUS + pleat * 0.43);
  return new Vector3(
    Math.cos(a) * radius,
    20.6 * Math.cos(v * Math.PI / 2) ** 1.12 - 0.7 + pleat * v ** 5 * 1.12 + lift,
    Math.sin(a) * radius,
  );
}

function createBell() {
  const bell = new Group();
  const green = new Color(palette.membrane);
  const jade = new Color(0x084e57);
  const color = new Color();
  const shell = new Mesh(surface(144, 42,
    (u, v) => bellPoint(u, v).toArray(),
    (u, v) => {
      const a = u * TAU;
      const folds = (0.5 + 0.5 * Math.cos(a * PETALS)) ** 2;
      const speckle = Math.sin(a * 57 + v * 34) * Math.sin(a * 123 - v * 54);
      const crest = Math.max(0, Math.cos(a + 2.1));
      const ridge = Math.sin(v * 21 + Math.sin(a * 8) * 0.2) ** 8;
      color.copy(jade).lerp(green, 0.24 + crest * 0.46 + folds * 0.15)
        .lerp(MINT, crest ** 3 * (0.26 + ridge * 0.20) + v ** 18 * 0.5)
        .multiplyScalar(1 + speckle * 0.085);
      return [color.r, color.g, color.b, 0.65 + crest * 0.23];
    },
  ), new MeshBasicMaterial({ ...translucent, vertexColors: true }));
  shell.renderOrder = -1;
  bell.add(shell);
  const rim = new MeshBasicMaterial({ ...translucent, color: MINT.clone().multiplyScalar(1.32), opacity: 0.82 });
  const rimGold = new MeshBasicMaterial({ ...translucent, color: GOLD, opacity: 0.56 });
  const ribs = new MeshBasicMaterial({ ...translucent, color: palette.rib, opacity: 0.32 });
  const under = new MeshBasicMaterial({ ...translucent, color: palette.membrane, opacity: 0.35 });
  const ring = (depth: number, lift: number, size: number, material: MeshBasicMaterial) => {
    const path = Array.from({ length: 144 }, (_, i) => bellPoint(i / 144, depth, lift));
    bell.add(filament(path, size, material, 216, true));
  };
  ring(0.995, 0.03, 0.21, rim);
  ring(0.988, -0.77, 0.095, rimGold);
  ring(0.80, 0.06, 0.088, ribs);
  ring(0.67, 0.04, 0.075, ribs);
  for (let i = 0; i < PETALS; i++) {
    const u = i / PETALS;
    const path = Array.from({ length: 18 }, (_, j) => {
      const v = 0.087 + j / 18 * 0.91;
      return bellPoint(u + Math.sin(v * 4) * 0.003, v, 0.10);
    });
    bell.add(filament(path, i % 3 === 0 ? 0.16 : 0.10, ribs, 35));
    const root = path.at(-1)!;
    const a = u * TAU;
    const fold = [root, root.clone().multiply(new Vector3(0.75, 1, 0.75)).add(new Vector3(0, 0.4, 0)),
      new Vector3(Math.cos(a - 0.17) * 12, -1.0, Math.sin(a - 0.17) * 12),
      new Vector3(Math.cos(a - 0.35) * 4, -4, Math.sin(a - 0.35) * 4)];
    bell.add(filament(fold, 0.26, under, 24));
  }
  bell.add(...batchMeshes(bell.children.filter(mesh => mesh !== shell) as Mesh[]));
  return bell;
}

function createStrands() {
  const group = new Group();
  const material = new MeshBasicMaterial({ ...translucent, vertexColors: true });
  const blue = new Color(0x257d83);
  const color = new Color();
  const point = new Vector3();
  for (const strand of STRANDS) {
    const width = (v: number) => strand.width * (1 - v * 0.83) * (1 + 0.17 * Math.sin(v * 53 + strand.phase));
    const geometry = surface(strand.ribbon ? 8 : 6, strand.ribbon ? 122 : 90,
      (u, v) => {
        strandPoint(strand, v, point);
        const a = strand.angle + v * 4.6 + Math.sin(v * 29 + strand.phase) * (strand.ribbon ? 0.66 : 0.15);
        if (strand.ribbon) {
          const w = (u * 2 - 1) * width(v) * (1.06 + 0.36 * Math.cos(v * 51 + strand.phase + u * 3));
          const frill = Math.cos(v * 49 + strand.phase + u * 7) * u * u * w * 0.69;
          return [point.x + Math.cos(a) * w + Math.sin(a) * frill, point.y, point.z + Math.sin(a) * w - Math.cos(a) * frill];
        }
        const r = width(v);
        return [point.x + Math.cos(u * TAU + a) * r, point.y, point.z + Math.sin(u * TAU + a) * r];
      },
      (u, v) => {
        const edge = strand.ribbon ? Math.abs(u * 2 - 1) ** 3 : (0.5 + 0.5 * Math.cos(u * TAU)) ** 2;
        const flecks = Math.sin(v * 129 - strand.phase + u * 3) ** 12;
        const flow = 0.52 + 0.24 * Math.sin(v * 15 + strand.phase) + edge * 0.22;
        color.copy(blue).lerp(MINT, flow * (1 - v * 0.32))
          .lerp(GOLD, edge * flecks * (strand.ribbon ? 0.67 : 0.36))
          .multiplyScalar(0.79 + edge * 0.41 + flecks * 0.41);
        return [color.r, color.g, color.b, (0.39 + 0.54 * edge) * (1 - v ** 12 * 0.72)];
      },
    );
    const mesh = new Mesh(geometry, material);
    group.add(mesh);
  }
  return { group, material };
}

function plankton() {
  const rng = mulberry32(9163);
  const material = new MeshBasicMaterial({ ...translucent, color: palette.mint, opacity: 0.56 });
  const points = new InstancedMesh(new OctahedronGeometry(1, 0), material, 1150);
  const grain = new Object3D();
  for (let i = 0; i < points.count; i++) {
    grain.position.set((rng() - 0.5) * 177, rng() * 166 - 123, (rng() - 0.43) * 169);
    const size = 0.025 + rng() ** 5 * 0.21;
    grain.scale.set(size, size * (0.6 + rng() * 2.5), size);
    grain.updateMatrix();
    points.setMatrixAt(i, grain.matrix);
    points.setColorAt(i, new Color().lerpColors(new Color(palette.water), GOLD, rng() * 0.75 + 0.21));
  }
  points.instanceMatrix.needsUpdate = true;
  return points;
}

function createWebs() {
  return BROODS.map(({ points }, index) => {
    const group = new Group();
    group.position.copy(CROWN);
    const material = new MeshBasicMaterial({ ...translucent, color: new Color(palette.violet).multiplyScalar(1.4), opacity: 0.74 });
    const strand = new MeshBasicMaterial({ ...translucent, color: palette.bruise, opacity: 0.69 });
    const sides = 11;
    const base = index * 0.32;
    const radius = 3.2 + index * 0.69;
    const nodes = Array.from({ length: sides }, (_, j) => {
      const a = j / sides * TAU + base;
      return new Vector3(Math.cos(a) * radius * 1.16, Math.sin(a) * radius, 2.5 + index * 0.65 + Math.sin(a * 3) * 0.48);
    });
    for (let j = 0; j < sides; j++) {
      const first = nodes[j];
      const next = nodes[(j + 1) % sides];
      const cross = nodes[(j + 3) % sides];
      group.add(filament([first, first.clone().lerp(next, 0.5).multiply(new Vector3(0.83, 0.83, 1.04)), next], 0.056, material, 8));
      group.add(filament([first, first.clone().lerp(cross, 0.55).add(new Vector3(0, 0, 0.68)), cross], 0.032, strand, 8));
    }
    points.forEach((point, slot) => {
      const position = broodPoint(point).sub(CROWN);
      const node = nodes[(slot * 4 + index) % sides];
      group.add(filament([node, node.clone().lerp(position, 0.52).add(new Vector3(0, 0.6, 0.3)), position], 0.043, strand, 12));
    });
    group.add(...batchMeshes(group.children.slice() as Mesh[]));
    return { group, material, strand };
  });
}

export function createReef(scene: Scene) {
  const previousFog = scene.fog;
  const fog = new FogExp2(palette.abyss, 0.0105);
  scene.fog = fog;
  const world = new Group();
  const animal = new Group();
  const dome = sky();
  const shafts = lightShafts();
  const dust = plankton();
  const bell = createBell();
  const { group: tails, material: skin } = createStrands();
  const webs = createWebs();
  const pulseMat = new MeshBasicMaterial({ ...translucent, color: GOLD.clone().multiplyScalar(1.67), opacity: 0.8 });
  const beads = new InstancedMesh(new OctahedronGeometry(1, 0), pulseMat, STRANDS.length * 3);
  const restorations = new InstancedMesh(beads.geometry, pulseMat, STRANDS.length * 4);
  const bead = new Object3D();
  beads.frustumCulled = restorations.frustumCulled = false;
  restorations.count = 0;
  world.add(dome, shafts, dust, animal);
  animal.add(bell, tails, beads, restorations, ...webs.map(web => web.group));
  scene.add(world);

  let clock = 0;
  return {
    update(dt: number, state: ReefState) {
      clock += dt;
      const restored = state.freedAt < 0 ? 0 : MathUtils.smoothstep(state.time - state.freedAt, 0, 2.7);
      const distance = state.freedAt < 0 ? 0 : MathUtils.smoothstep(state.time, pullbackStart(state.freedAt), PULLBACK_END);
      dust.position.set(Math.sin(clock * 0.19) * 1.5, -clock % 70 * 0.11, Math.cos(clock * 0.13) * 0.46);
      shafts.position.x = Math.sin(clock * 0.17) * 5;
      bell.scale.set(1 + Math.sin(clock * 0.76) * 0.018, 1 + Math.sin(clock * 0.76 - 1.2) * 0.056, 1 + Math.sin(clock * 0.76) * 0.018);
      animal.position.set(restored * (Math.sin(clock * 0.55) * 0.8 + distance * 2.7), restored * (0.4 + distance * 2.1), 0);
      animal.rotation.z = restored * Math.sin(clock * 0.43) * 0.031;
      fog.density = MathUtils.lerp(0.0105, 0.00355, distance);
      const brightening = Math.min(1, state.clears / 32);
      skin.color.setRGB(0.82 + brightening * 0.16 + state.beat * 0.14 + restored * 0.43,
        0.97 + brightening * 0.06 + state.beat * 0.10 + restored * 0.21, 1 + restored * 0.10);
      webs.forEach(({ group, material, strand }, index) => {
        const opened = state.openedAt[index];
        const unravel = opened < 0 ? 0 : MathUtils.smoothstep(state.time - opened, 0, 0.86);
        group.visible = state.time >= MARKERS.crown && unravel < 1 && state.freedAt < 0;
        material.opacity = (0.51 + state.beat * 0.27) * (1 - unravel);
        strand.opacity = 0.61 * (1 - unravel);
        group.scale.setScalar(1 - unravel * 0.32);
        group.rotation.z = Math.sin(clock * 1.5 + index) * 0.065 + unravel * 0.55;
      });
      for (let i = 0; i < STRANDS.length; i++) {
        const strand = STRANDS[i];
        for (let j = 0; j < 3; j++) {
          const v = (clock * (0.105 + restored * 0.055) + j / 3 + (1 - restored) * strand.phase * 0.067) % 1;
          strandPoint(strand, v, bead.position);
          const radius = (0.084 + strand.width * 0.11) * (1 + restored * 1.12) * (0.66 + state.beat * 0.38) * Math.sin(v * Math.PI) ** 0.35;
          bead.scale.set(radius, radius * (3.3 + restored * 3), radius);
          bead.updateMatrix();
          beads.setMatrixAt(i * 3 + j, bead.matrix);
        }
      }
      beads.instanceMatrix.needsUpdate = true;
      let count = 0;
      for (const [index, { time, depth }] of state.rinsed) {
        const age = state.time - time;
        if (age > 1.8) continue;
        const strand = STRANDS[index];
        for (let j = 0; j < 4; j++) {
          const v = depth + age * 0.24 - j * 0.02;
          if (v <= 0 || v >= 1) continue;
          strandPoint(strand, v, bead.position);
          const width = (0.26 - j * 0.037) * (1 - age / 1.8) * (1 - v * 0.3);
          bead.scale.set(width, width * (7.5 - j * 0.7), width);
          bead.updateMatrix();
          restorations.setMatrixAt(count++, bead.matrix);
        }
      }
      restorations.count = count;
      if (count > 0) restorations.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      world.removeFromParent();
      dust.dispose();
      beads.dispose();
      restorations.dispose();
      disposeObject3D(world);
      scene.fog = previousFog;
    },
  };
}
