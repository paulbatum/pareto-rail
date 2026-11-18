import {
  Color, DoubleSide, Group, IcosahedronGeometry, Mesh, MeshBasicMaterial, OctahedronGeometry, RingGeometry,
  SphereGeometry, TorusGeometry, Vector3,
} from 'three';
import { glyphOnCells } from '../../../engine/glyphs';
import { batchMeshes, filament, surface } from './geometry';
import { palette } from './palette';

const TAU = Math.PI * 2;

export function createModels() {
  const resources = new Set<{ dispose(): void }>();
  const shared = <T extends { dispose(): void }>(item: T) => { resources.add(item); return item; };
  const skin = shared(new MeshBasicMaterial({ color: palette.ink }));
  const shell = shared(new MeshBasicMaterial({ color: palette.shell, side: DoubleSide }));
  const border = shared(new MeshBasicMaterial({ color: palette.violet }));
  const bruised = shared(new MeshBasicMaterial({ color: palette.bruise, side: DoubleSide }));
  const eye = shared(new MeshBasicMaterial({ color: new Color(palette.eye).multiplyScalar(1.65), fog: false }));
  const gold = shared(new MeshBasicMaterial({ color: new Color(palette.lamp).multiplyScalar(1.56), fog: false }));
  const jade = shared(new MeshBasicMaterial({ color: palette.kelp, fog: false }));
  const ringInk = shared(new MeshBasicMaterial({ color: palette.ink, fog: false, depthWrite: false, depthTest: false, side: DoubleSide }));
  const ringGold = shared(new MeshBasicMaterial({ color: palette.pollen, fog: false, depthWrite: false, depthTest: false, side: DoubleSide }));
  const ringDenied = shared(new MeshBasicMaterial({ color: palette.reject, fog: false, depthWrite: false, depthTest: false, side: DoubleSide }));
  const sphere = shared(new SphereGeometry(1, 14, 9));
  const gem = shared(new IcosahedronGeometry(1, 0));
  const shard = shared(new OctahedronGeometry(1, 0));
  const eyeRim = shared(new TorusGeometry(1, 0.095, 6, 22));
  const arcs = shared(new RingGeometry(0.92, 1, 13, 1, 0.25, 1.05));
  const arcShadow = shared(new RingGeometry(0.887, 1.032, 13, 1, 0.22, 1.11));
  const marker = shared(new TorusGeometry(1, 0.047, 5, 26));
  const arcTick = shared(new RingGeometry(0.84, 1, 4, 1, 0.10, 0.22));
  const rayWing = shared(surface(10, 10,
    (u, v) => {
      const x = u * 1.66;
      const petal = Math.sin(Math.PI * (u * 0.82 + 0.16));
      return [x, (v - 0.5) * petal * 1.11 - u * u * 0.18, -u * 0.25 - 0.26 * Math.sin(v * Math.PI) * u];
    },
    (u, v) => {
      const dark = new Color(palette.ink);
      const light = new Color(palette.violet);
      const veins = Math.sin(v * 12.5 + u * 2.5) ** 14 * 0.36;
      const edge = Math.max(0, 1 - Math.min(v, 1 - v) * 10);
      const color = dark.lerp(light, (0.19 + veins + edge * 0.48) * (0.7 + 0.3 * u));
      return [color.r, color.g, color.b, 1];
    },
  ));
  const wingMat = shared(new MeshBasicMaterial({ vertexColors: true, side: DoubleSide }));

  function part(group: Group, geometry: typeof gem | typeof rayWing, material: MeshBasicMaterial,
    x: number, y: number, z: number, sx: number, sy: number, sz: number) {
    const mesh = new Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.scale.set(sx, sy, sz);
    group.add(mesh);
    return mesh;
  }

  function curled(points: Vector3[], radius: number, material: MeshBasicMaterial) {
    const mesh = filament(points, radius, material, 22);
    shared(mesh.geometry);
    return mesh;
  }

  const claspLeg = curled([
    new Vector3(0.34, 0.06, 0.06), new Vector3(0.77, 0.18, 0.04),
    new Vector3(0.77, 0.30, 0.42), new Vector3(0.38, 0.38, 0.62),
  ], 0.093, bruised);
  const rayTail = curled([
    new Vector3(0, -0.27, 0), new Vector3(0.15, -0.53, -0.15),
    new Vector3(-0.14, -0.84, -0.28), new Vector3(-0.28, -1.05, 0.05),
  ], 0.065, border);
  const spiralArm = curled(Array.from({ length: 12 }, (_, i) => {
    const u = i / 11;
    const a = u * 2.4;
    const r = 0.24 + 1.02 * u;
    return new Vector3(r * Math.cos(a), r * Math.sin(a), 0.18 * Math.sin(u * Math.PI * 2));
  }), 0.092, border);
  const parentAnchor = curled([
    new Vector3(0.56, 0.32, -0.3), new Vector3(1.8, 0.32, -0.25),
    new Vector3(2.6, 0.66, -0.72), new Vector3(3.3, 0.42, -1.35),
    new Vector3(4.1, 0.0, -2.45),
  ], 0.19, bruised);

  const bodies = new Map<string, { staticBody: Group; ornament: Mesh[] }>();

  function buildBody(kind: string, letter?: string) {
    const body = new Group();
    const ornament: Mesh[] = [];

    if (letter) {
      const frame = part(body, sphere, skin, 0, 0, -0.10, 0.88, 1.13, 0.19);
      frame.rotation.z = -0.11;
      part(body, eyeRim, jade, 0, 0, 0.035, 0.82, 1.04, 0.31);
      for (const { x, y } of glyphOnCells(letter)) {
        part(body, shard, gold, (x - 2) * 0.242, (3 - y) * 0.238, 0.14, 0.149, 0.150, 0.100);
      }
    } else if (kind === 'clasp') {
      part(body, sphere, skin, 0, 0, 0, 0.69, 0.72, 0.55);
      for (let i = 0; i < 4; i++) {
        const y = (i - 1.5) * 0.31;
        part(body, gem, i % 2 === 0 ? shell : bruised, 0, y, 0.20, 0.66 - 0.11 * Math.abs(y), 0.28, 0.47);
        for (const sign of [-1, 1]) {
          const leg = claspLeg.clone();
          leg.position.y = y * 0.86;
          leg.scale.x = sign * (0.92 - Math.abs(y) * 0.2);
          leg.rotation.x = (i - 1.5) * 0.31;
          body.add(leg);
        }
      }
      part(body, shard, eye, 0, 0.48, 0.55, 0.20, 0.24, 0.16);
    } else if (kind === 'ray') {
      part(body, sphere, skin, 0, 0, 0, 0.37, 0.54, 0.34);
      for (const sign of [1, -1]) {
        const wing = part(body, rayWing, wingMat, sign * 0.15, -0.05, 0, sign, 1, 1);
        ornament.push(wing);
        part(body, shard, eye, sign * 0.16, 0.14, 0.29, 0.10, 0.13, 0.085);
      }
      body.add(rayTail.clone());
    } else if (kind === 'spiral') {
      part(body, gem, skin, 0, 0, 0, 0.55, 0.55, 0.45);
      for (let i = 0; i < 3; i++) {
        const arm = spiralArm.clone();
        arm.rotation.z = i * TAU / 3;
        body.add(arm);
        const a = 2.4 + i * TAU / 3;
        part(body, shard, bruised, 1.13 * Math.cos(a), 1.13 * Math.sin(a), 0, 0.16, 0.17, 0.23);
      }
      part(body, eyeRim, shell, 0, 0, 0.24, 0.46, 0.46, 0.80);
      part(body, shard, eye, 0, 0, 0.27, 0.30, 0.30, 0.29);
    } else {
      part(body, sphere, skin, 0, 0, -0.64, 2.66, 2.17, 1.77);
      part(body, sphere, bruised, 0, 0, 0.37, 1.51, 1.71, 1.08);
      for (let i = 0; i < 8; i++) {
        const a = i * TAU / 8;
        const anchor = parentAnchor.clone();
        anchor.rotation.z = a;
        body.add(anchor);
        const plate = part(body, gem, i % 2 === 0 ? shell : skin, Math.cos(a) * 1.33, Math.sin(a) * 1.33, 0.76, 0.75, 1.31, 0.57);
        plate.rotation.z = a - Math.PI / 2;
        ornament.push(plate);
        part(body, shard, border, Math.cos(a) * 2.17, Math.sin(a) * 1.98, 0.26, 0.22, 0.22, 0.43);
      }
      part(body, eyeRim, border, 0, 0, 1.22, 0.86, 1.10, 1.20);
      part(body, sphere, skin, 0, 0, 1.38, 0.73, 0.98, 0.25);
      part(body, shard, eye, 0, 0, 1.60, 0.39, 0.86, 0.28);
      part(body, shard, skin, 0, 0, 1.85, 0.09, 0.38, 0.05);
    }

    const staticBody = new Group();
    for (const mesh of batchMeshes(body.children.filter(child => !ornament.includes(child as Mesh)) as Mesh[], false)) {
      shared(mesh.geometry);
      staticBody.add(mesh);
    }
    return { staticBody, ornament };
  }

  function target(kind: string, letter?: string) {
    const key = letter ?? kind;
    let template = bodies.get(key);
    if (!template) {
      template = buildBody(kind, letter);
      bodies.set(key, template);
    }
    const group = new Group();
    const body = template.staticBody.clone();
    const ornament = template.ornament.map(mesh => mesh.clone());
    const sight = new Group();
    for (const piece of ornament) body.add(piece);
    group.add(body, sight);
    const marks: Mesh[] = [];
    for (let i = 0; i < 4; i++) {
      const shadow = new Mesh(arcShadow, ringInk);
      const mark = new Mesh(arcs, ringGold);
      shadow.rotation.z = mark.rotation.z = i * Math.PI / 2;
      shadow.renderOrder = 19;
      mark.renderOrder = 20;
      sight.add(shadow, mark);
      marks.push(mark);
    }
    sight.visible = false;
    return { group, body, sight, marks, ornament, kind, letter, locked: false, denied: 0, locks: 0 };
  }

  function projectile() {
    const root = new Group();
    part(root, shard, gold, 0, 0, -0.3, 0.115, 0.115, 0.46);
    part(root, shard, jade, 0, 0, 0.49, 0.067, 0.067, 0.62);
    return root;
  }

  function reticle() {
    const group = new Group();
    const main = new Mesh(marker, ringGold);
    main.scale.setScalar(0.28);
    main.renderOrder = 25;
    group.add(main);
    const ticks = Array.from({ length: 6 }, (_, index) => {
      const tick = new Mesh(arcTick, ringGold);
      tick.rotation.z = Math.PI / 2 + index * TAU / 6;
      tick.scale.setScalar(0.56);
      tick.renderOrder = 25;
      group.add(tick);
      return tick;
    });
    return { group, main, ticks };
  }

  return { target, projectile, reticle, ringGold, ringDenied, dispose: () => resources.forEach(item => item.dispose()) };
}
