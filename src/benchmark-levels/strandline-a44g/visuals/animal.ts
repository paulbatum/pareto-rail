import { AdditiveBlending, CatmullRomCurve3, Color, Float32BufferAttribute, Group, Vector3 } from 'three';
import { currentAt, spawns } from '../gameplay';
import { point, rng, tau, Tissue } from './tissue';

const jade = new Color(0x36b18b),
  milk = new Color(0xb6ecc0),
  honey = new Color(0xfac774).multiplyScalar(1.24);
const cobalt = new Color(0x0b535e),
  aqua = new Color(0x42c6bb);
const base = point(0, 23, -119);
function canopy(a: number, t: number) {
  const theta = t * 1.69,
    flute = Math.cos(24 * a + 1.6 * Math.sin(3 * a) + t * 1.4);
  const r = 42 * Math.sin(theta) * (1 + 0.027 * Math.cos(6 * a + t) + 0.018 * t * t * flute);
  return point(
    r * Math.cos(a),
    29 * Math.cos(theta) + 1.7 * Math.cos(a * 3 + 0.8) * t + 2.1 * flute * t ** 5,
    0.87 * r * Math.sin(a),
  );
}
export function createAnimal() {
  const animal = new Group(),
    bell = new Group(),
    tissue = new Tissue(),
    canals = new Tissue(),
    fringe = new Tissue();
  bell.name = 'Umbrella';
  bell.position.copy(base);
  animal.add(bell);
  const random = rng(7744);
  tissue.sheet(
    216,
    46,
    (u, t) => canopy(u * tau, t),
    (u, t) => {
      const a = u * tau,
        ray = 0.5 + 0.5 * Math.cos(a * 24 + 1.6 * Math.sin(3 * a) + t * 1.4);
      const reflected = Math.max(0, Math.cos(a + 0.8)) * 0.25;
      const light =
        0.12 + 0.29 * (1 - t) + 0.26 * ray + 0.18 * ray ** 8 + reflected + 0.05 * Math.sin(t * 54 + ray * 3);
      return cobalt
        .clone()
        .lerp(jade, light)
        .lerp(milk, ray ** 12 * 0.28 + Math.exp(-((t - 0.85) ** 2) / 0.001) * 0.21);
    },
  );
  const mantle = tissue.mesh(0.9);
  // Small clusters of ocelli follow the lobes, beneath the radial canal tips.
  for (let j = 0; j < 28; j++) {
    const a = (tau * j) / 28;
    for (let i = 0; i < 11; i++) {
      const q = canopy(a + (random() - 0.5) * 0.12, 0.64 + (i % 4) * 0.037 + random() * 0.023).multiplyScalar(
        1.012,
      );
      const r = 0.11 + 0.22 * random();
      canals.pearl(q.x, q.y, q.z, r, r * 0.78, r, j % 3 === 0 ? honey : milk, 8, 5);
    }
  }
  bell.add(mantle);
  // Y-shaped gastrovascular canals divide again just inside the scalloped lip.
  for (let i = 0; i < 28; i++) {
    const a = (i * tau) / 28;
    const trunk = (t: number) =>
      canopy(a + 0.035 * Math.sin(t * 7 + a * 3), 0.035 + t * 0.94).multiplyScalar(1.008);
    canals.cord(
      trunk,
      (t) => 0.08 + 0.12 * t,
      (t) => jade.clone().lerp(milk, 0.46 + 0.33 * t),
      48,
      4,
    );
    for (const side of [-1, 1]) {
      const branch = (t: number) =>
        canopy(
          a + 0.035 * Math.sin((0.55 + t * 0.45) * 7 + a * 3) + side * 0.1 * t ** 0.82,
          0.55 + t * 0.425,
        ).multiplyScalar(1.01);
      canals.cord(
        branch,
        (t) => 0.12 - 0.05 * t,
        () => milk,
        25,
        4,
      );
      for (let k = 0; k < 5; k++) {
        const p = branch(0.59 + k * 0.08);
        canals.pearl(p.x, p.y, p.z, 0.23, 0.16, 0.23, honey, 6, 4);
      }
    }
  }
  for (let k = 0; k < 3; k++) {
    const edge = (u: number) => canopy(u * tau, 1 - k * 0.027);
    canals.cord(
      edge,
      () => (k === 0 ? 0.34 : 0.1),
      () => (k === 0 ? honey : milk),
      300,
      5,
    );
  }
  for (let i = 0; i < 68; i++) {
    const p = canopy((i * tau) / 68, 1),
      len = 2 + random() * 6;
    fringe.cord(
      (t) => p.clone().add(point(Math.cos(i) * t * 2, -len * t, 0.8 * Math.sin(6 * t + i) * t)),
      (t) => 0.28 * (1 - 0.94 * t),
      (t) => milk.clone().lerp(jade, t),
      12,
    );
  }
  // Pleated subumbrella and the four petal-shaped gastric pouches inside it.
  fringe.sheet(
    200,
    8,
    (u, t) => {
      const p = canopy(u * tau, 1),
        s = 0.4 + 0.6 * t;
      return point(
        p.x * s,
        p.y - 4.8 * Math.sin(t * Math.PI) + 0.8 * Math.sin(u * tau * 64) * t * (1 - t),
        p.z * s,
      );
    },
    (u, t) => cobalt.clone().lerp(jade, 0.28 + 0.32 * Math.cos(u * tau * 48) ** 2 + 0.25 * t),
  );
  for (let k = 0; k < 4; k++) {
    const a = (k * tau) / 4 + 0.35;
    canals.cord(
      (t) => {
        const angle = a + 0.41 * Math.sin(t * tau),
          r = 9 + 6 * Math.cos(t * tau);
        return point(r * Math.cos(angle), -4 - 1.6 * Math.sin(t * tau) ** 2, r * Math.sin(angle));
      },
      (t) => 0.5 + 0.25 * Math.sin(t * Math.PI),
      () => honey,
      45,
      7,
    );
  }
  bell.add(fringe.mesh(0.64), canals.mesh());
  const silk = new Tissue(),
    lights = new Tissue(),
    lace = new Tissue();
  // The long marginal tentacles hang first, then stream down-current together.
  for (let i = 0; i < 84; i++) {
    const a = (i * tau) / 84,
      root = canopy(a, 0.98).add(base);
    const length = 46 + 147 * random(),
      depth = 40 + random() * 47,
      phase = random() * tau;
    const amp = 3.5 + random() * 5,
      width = 0.09 + random() ** 2 * 0.42,
      freq = 4 + random() * 3;
    const path = (t: number) =>
      point(
        root.x + Math.sin(t * freq * 2.2 + phase) * amp * t + 14 * Math.sin(t * 5 + a) * t,
        root.y - depth * t ** 0.67 + 8 * t * Math.sin(t * 12 + phase),
        root.z + length * t ** 1.58 + 3 * Math.sin(t * 8 + a) * t,
      );
    silk.cord(
      path,
      (t) => width * (1 - 0.92 * t),
      (t) => aqua.clone().lerp(jade, 0.4 + 0.35 * Math.sin(18 * t + phase)),
      65,
      5,
    );
    for (let j = 1; j < 25; j++) {
      const t = j / 26,
        p = path(t),
        r = (0.1 + width * 0.4) * (1 - 0.66 * t);
      lights.pearl(p.x, p.y, p.z, r, r * 1.49, r * 1.66, j % 5 === 0 ? honey : milk, 7, 5);
    }
  }
  // Frilled oral arms have a folded free edge and a thicker axial canal.
  for (let k = 0; k < 8; k++) {
    const a = (k * tau) / 8,
      amp = 3 + random() * 2,
      len = 94 + 72 * random();
    const spine = (t: number) =>
      point(
        13 * Math.cos(a) + amp * t * Math.sin(11 * t + a) + 10 * t * Math.sin(5 * t + a),
        20 - (42 + 10 * Math.cos(a)) * t ** 0.82 + 4 * t * Math.sin(10 * t + a),
        -118 + 10 * Math.sin(a) + len * t ** 1.35,
      );
    lace.sheet(
      8,
      180,
      (u, t) => {
        const p = spine(t),
          angle = t * 9 + a,
          ruff = Math.sin(t * 119 + a * 4 + 1.9 * u) * u * u;
        const r = (u - 0.12) * (4.4 + 1.65 * Math.sin(t * 15 + a)) * (1 - t ** 1.45);
        return p.add(
          point(r * Math.cos(angle) + 1.2 * ruff, -1.9 * ruff * (1 - t) + r * Math.sin(angle), ruff),
        );
      },
      (u, t) =>
        jade
          .clone()
          .lerp(milk, 0.13 + 0.48 * u ** 3 + 0.2 * Math.sin(t * 119 + u * 1.9 + a * 4))
          .lerp(honey, 0.17 * u ** 6),
    );
    silk.cord(
      spine,
      (t) => 0.39 * (1 - 0.95 * t),
      () => milk,
      90,
    );
  }
  // The same coordinates drive each parasite's attachment and its host filament.
  const attachmentPaths = new Map<number, CatmullRomCurve3>();
  for (const [index, { kind, data }] of spawns.entries()) {
    if (kind === 'brood') continue;
    const { perch, seed, dir } = data,
      a = seed;
    const touch = perch.clone().addScaledVector(dir, 0.7);
    const angle = Math.atan2((touch.z - base.z) / 0.87, touch.x);
    const root = canopy(angle + 0.46 * Math.sin(a), 0.98).add(base);
    const tail = touch.clone().add(point(3 * Math.sin(a), -12, 17));
    const curve = new CatmullRomCurve3([
      root,
      root
        .clone()
        .lerp(touch, 0.45)
        .add(point(4 * Math.sin(a), -12, 1)),
      touch.clone().add(point(-1, 6, -10)),
      touch,
      tail,
      tail.clone().add(point(2, -3, 6)),
    ]);
    attachmentPaths.set(index, curve);
    silk.cord(
      (t) => curve.getPoint(t),
      (t) => 0.26 * (1 - t * 0.93),
      (t) => jade.clone().lerp(milk, 0.3 + 0.26 * Math.sin(t * 38 + a)),
      54,
    );
    for (let j = 0; j < 20; j++) {
      const p = curve.getPoint(0.19 + j * 0.04);
      lights.pearl(p.x, p.y, p.z, 0.14, 0.2, 0.16, honey, 8, 5);
    }
  }
  const ribbons = lace.mesh(0.52),
    threads = silk.mesh(0.7),
    nodes = lights.mesh(0.64);
  nodes.material.blending = AdditiveBlending;
  nodes.name = 'Photophores';
  for (const membrane of [ribbons, threads, nodes]) {
    const g = membrane.geometry,
      positions = g.getAttribute('position'),
      offsets = [];
    const vertex = new Vector3();
    for (let i = 0; i < positions.count; i++) {
      const d = currentAt(vertex.fromBufferAttribute(positions, i));
      offsets.push(d.x, d.y, d.z);
    }
    g.morphTargetsRelative = true;
    g.morphAttributes.position = [new Float32BufferAttribute(offsets, 3)];
    membrane.updateMorphTargets();
  }
  animal.add(threads, ribbons, nodes);
  // Three little waves follow the cleared tentacle back to its root.
  const flash = new Tissue();
  flash.pearl(0, 0, 0, 0.23, 0.28, 0.23, honey, 10, 6);
  const light = flash.mesh(0.72);
  light.material.blending = AdditiveBlending;
  const currents = Array.from({ length: 12 }, () => {
    const lamp = light.clone();
    lamp.name = 'Restoration pulse';
    lamp.visible = false;
    animal.add(lamp);
    return { lamp, started: 0, curve: undefined as CatmullRomCurve3 | undefined };
  });
  let cursor = 0;
  function restore(index: number, at: number) {
    const curve = attachmentPaths.get(index);
    if (!curve) return;
    for (let i = 0; i < 3; i++) {
      const wave = currents[cursor++ % currents.length];
      wave.curve = curve;
      wave.started = at + 0.09 * i;
    }
  }
  return {
    animal,
    restore,
    update(t: number, health: number, release: number, pulse: number, flowTime: number) {
      // A contraction propagates through the hood. The trailing tissues follow more slowly.
      const breath = Math.sin(t * 1.38);
      mantle.material.color.setRGB(1 + 0.52 * release, 1 + 0.45 * release, 1 - 0.08 * release);
      bell.scale.set(1 + 0.011 * breath, 1 - 0.032 * breath, 1 + 0.014 * breath);
      const current = Math.sin(flowTime * 0.83);
      for (const mesh of [ribbons, threads, nodes]) mesh.morphTargetInfluences![0] = current;
      for (const wave of currents) {
        const age = t - wave.started;
        wave.lamp.visible = !!wave.curve && age >= 0 && age < 1.8;
        if (!wave.lamp.visible || !wave.curve) continue;
        wave.curve.getPoint(0.6 * (1 - age / 1.8), wave.lamp.position);
        wave.lamp.position.addScaledVector(currentAt(wave.lamp.position), current);
        wave.lamp.scale.setScalar(0.8 + 1.15 * Math.sin((Math.PI * age) / 1.8));
      }
      nodes.material.color.setRGB(
        0.7 + health * 0.45 + 0.15 * pulse,
        0.8 + health * 0.32,
        0.83 + health * 0.12,
      );
      threads.material.color.setRGB(0.73 + health * 0.46, 0.84 + health * 0.25, 0.92);
      animal.position.set(release * 5, release * (5 + 0.7 * breath), -release * 7);
    },
  };
}
