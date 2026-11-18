import {
  BoxGeometry,
  Color,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  OctahedronGeometry,
  RingGeometry,
  TorusGeometry,
  type Object3D,
} from 'three';
import { glyphOnCells } from '../../../engine/glyphs';
import { cyan, lava } from './ships';
import { Shipyard, shipMesh } from './yard';

const bright = (hex: number, gain = 1) =>
  new MeshBasicMaterial({ color: new Color(hex).multiplyScalar(gain), side: DoubleSide });
const ice = bright(0xccffff, 2.1),
  amber = bright(0xffb25e, 2.1),
  light = bright(0x64fff0, 1.8);
const coal = 0x352838,
  back = 0x162638;
const templates = new Map<string, Group>();
function foil(s: Shipyard, side: number, points: number[][], ridge: number[], color: number) {
  for (let j = 0; j < points.length; j++) {
    const a = points[j],
      b = points[(j + 1) % points.length];
    s.tri(
      [a[0] * side, a[1], a[2]],
      [b[0] * side, b[1], b[2]],
      [ridge[0] * side, ridge[1], ridge[2]],
      j === 1 ? 0xd36a45 : color,
      1,
      false,
    );
  }
}
function fighter(kind: string) {
  const s = new Shipyard(),
    group = new Group();
  const manta = kind === 'manta',
    drill = kind === 'spindle';
  s.loft(
    0,
    0,
    0,
    [
      [-1.5, 0.4, 0.3],
      [-0.7, 0.59, 0.42],
      [0.64, 0.48, 0.43],
      [1.6, 0.1, 0.12],
    ],
    [0x93565d, 0xaf705c, coal],
  );
  s.loft(
    0,
    0.2,
    0.35,
    [
      [-0.8, 0.24, 0.15],
      [-0.36, 0.36, 0.28],
      [0.4, 0.3, 0.19],
      [0.81, 0.09, 0.08],
    ],
    [0xff9743],
    1.7,
    false,
  );
  for (const side of [-1, 1]) {
    const w = manta ? 2.3 : 1.66;
    if (!drill) {
      const tip = manta ? 0.47 : 1.06;
      foil(
        s,
        side,
        [
          [0.24, 0.12, 1.06],
          [w, tip, -0.67],
          [w * 0.91, tip - 0.28, -1.74],
          [0.54, -0.23, -1.0],
        ],
        [w * 0.69, 0.07, -0.34],
        manta ? 0xb76660 : 0xb34949,
      );
      foil(
        s,
        side,
        [
          [w * 0.91, tip - 0.28, -1.74],
          [w, tip, -0.67],
          [w + 0.04, tip + 0.39, -0.99],
        ],
        [w - 0.055, tip + 0.19, -1.03],
        0xf29859,
      );
      s.box(side * w * 0.78, 0.02, -0.74, 0.27, 0.24, 1.36, coal);
      s.box(side * w * 0.78, 0.02, -1.44, 0.19, 0.15, 0.09, lava, 2, false);
    }
    s.box(side * 0.34, -0.06, -1.46, 0.28, 0.22, 0.22, lava, 2.4, false);
  }
  if (drill) {
    for (let i = 0; i < 3; i++) {
      const leaf = new Shipyard();
      foil(
        leaf,
        1,
        [
          [0.1, 0.18, 0.65],
          [0.9, 1.44, -0.54],
          [0.61, 2.04, -1.0],
          [-0.07, 1.37, -0.74],
          [-0.28, 0.25, 0.19],
        ],
        [0.21, 1.0, 0.2],
        0xa75f76,
      );
      leaf.box(0.59, 1.75, -0.74, 0.25, 0.46, 0.13, 0xff8257, 1.5, false);
      const fin = shipMesh(leaf);
      fin.rotation.z = (i * Math.PI * 2) / 3;
      group.add(fin);
    }
  }
  s.box(0, -0.03, 1.38, 0.37, 0.23, 0.37, 0xffdb89, 2.5, false);
  group.add(shipMesh(s));
  return group;
}

export function friendlyInterceptor() {
  const s = new Shipyard();
  s.loft(
    0,
    0,
    0,
    [
      [-2.2, 0.39, 0.23],
      [-0.9, 0.56, 0.39],
      [0.7, 0.39, 0.34],
      [2.45, 0.1, 0.14],
    ],
    [0xc2d8e6, 0x57738b, 0x394d67],
  );
  s.loft(
    0,
    0.29,
    0.36,
    [
      [-0.63, 0.31, 0.11],
      [-0.22, 0.35, 0.21],
      [0.65, 0.13, 0.1],
    ],
    [0x6ae0ee],
  );
  for (const side of [-1, 1]) {
    foil(
      s,
      side,
      [
        [0.2, 0.1, 1.4],
        [2.36, 0.2, -0.84],
        [2.12, 0.11, -1.79],
        [0.44, -0.19, -0.75],
      ],
      [1.2, 0.21, -0.39],
      0xbdcddb,
    );
    s.loft(
      side * 1.09,
      -0.1,
      0,
      [
        [-1.98, 0.24, 0.23],
        [-1.5, 0.32, 0.27],
        [0.48, 0.25, 0.23],
        [1.19, 0.12, 0.1],
      ],
      [0x91afc6],
    );
    s.box(side * 1.09, -0.1, -2.0, 0.4, 0.29, 0.07, cyan, 2.6, false);
    foil(
      s,
      side,
      [
        [0.31, 0.1, -1.01],
        [0.85, 0.93, -2.13],
        [0.76, 0.86, -2.55],
        [0.29, 0.05, -1.93],
      ],
      [0.58, 0.52, -1.92],
      0x91afc5,
    );
  }
  return shipMesh(s);
}

const goldRing = new TorusGeometry(1, 0.085, 6, 28);
function battery(kind: string) {
  const group = new Group(),
    s = new Shipyard(),
    rotor = new Group();
  rotor.name = 'rotor';
  const core = kind === 'reactor',
    turret = kind === 'turret';
  s.loft(
    0,
    -1.7,
    0,
    [
      [-2.6, 1.25, 0.66],
      [-1.95, 2.1, 0.73],
      [1.65, 2.1, 0.73],
      [2.4, 1.45, 0.61],
    ],
    [coal, 0x8b5f5b],
  );
  if (turret) {
    s.loft(
      0,
      0,
      0,
      [
        [-1.8, 0.82, 0.62],
        [-1.21, 1.45, 0.8],
        [1.4, 1.24, 0.79],
        [1.9, 0.68, 0.6],
      ],
      [0xa67570, 0x704558],
    );
    for (const side of [-1, 1]) s.box(side * 0.75, 0.27, 2, 0.43, 0.47, 3.2, 0xba8b7b);
    s.box(0, 0.3, 1.86, 0.82, 0.38, 0.17, lava, 2.4, false);
  } else {
    for (const side of [-1, 1]) {
      s.box(side * 1.58, -0.12, 0, 0.42, 3.2, 1.04, 0xaa765c);
      s.box(side * 1.58, 1.38, 0, 0.5, 0.38, 1.1, lava, 2, false);
    }
    const gem = new Mesh(new OctahedronGeometry(core ? 1.34 : 1.15, 0), core ? ice : amber);
    gem.scale.y = 1.48;
    rotor.add(gem);
    for (let j = 0; j < 2; j++) {
      const ring = new Mesh(goldRing, j ? amber : bright(0xab5662));
      ring.rotation.set(Math.PI / 2 + (j ? 0.44 : -0.41), 0, j * 0.9);
      ring.position.y = j ? 0.62 : -0.58;
      ring.scale.setScalar(1.52);
      if (j === 0) ring.name = 'collar';
      rotor.add(ring);
    }
  }
  group.add(shipMesh(s), rotor);
  if (core) {
    const shutter = new Shipyard();
    shutter.loft(
      0,
      0.18,
      0,
      [
        [-1.75, 0.85, 1.42],
        [-0.88, 1.38, 1.61],
        [1.45, 1.21, 1.55],
      ],
      [0x985660, 0x573748],
    );
    for (let k = 0; k < 3; k++) shutter.box(0, 0.7 - k * 0.45, 1.5, 1.42, 0.13, 0.1, lava, 1.5, false);
    const cover = shipMesh(shutter);
    cover.name = 'shield shutter';
    group.add(cover);
  }
  return group;
}

function plaque(character: string) {
  const s = new Shipyard(),
    w = 1.01,
    h = 1.44;
  s.loft(
    0,
    0,
    0,
    [
      [-0.2, w * 0.93, h * 0.95],
      [-0.09, w, h],
      [0, w, h],
    ],
    [back, 0x6d93a5],
  );
  s.box(0, 0, 0.035, 1.77, 2.61, 0.07, 0x152334, 1, false);
  for (const cell of glyphOnCells(character))
    s.box((cell.x - 2) * 0.274, (3 - cell.y) * 0.276, 0.104, 0.26, 0.256, 0.08, 0xf0f9ec, 1.28, false);
  s.box(-0.81, 0.24, 0.13, 0.045, 1.77, 0.03, cyan, 1.5, false);
  s.box(0.66, -1.15, 0.12, 0.32, 0.08, 0.03, lava, 1.2, false);
  for (let i = 0; i < 4; i++) s.box(-0.66 + i * 0.13, -1.15, 0.12, 0.067, 0.08, 0.03, cyan, 1.5, false);
  const g = new Group();
  g.add(shipMesh(s));
  return g;
}

const arcGeo = new RingGeometry(1, 1.085, 10, 1, 0.17, 1.15);
function brackets(radius: number) {
  const g = new Group();
  for (let i = 0; i < 4; i++) {
    const m = new Mesh(arcGeo, light);
    m.rotation.z = (i * Math.PI) / 2;
    g.add(m);
  }
  g.name = 'lock';
  g.visible = false;
  g.scale.setScalar(radius);
  return g;
}
export function target(kind: string, letter?: string) {
  const key = letter ?? kind;
  if (!templates.has(key)) {
    let group: Group;
    if (letter) group = plaque(letter);
    else if (kind === 'flak') {
      group = new Group();
      group.add(
        new Mesh(new OctahedronGeometry(0.7), amber),
        new Mesh(new TorusGeometry(0.94, 0.075, 5, 8), bright(0xff5843, 2)),
      );
    } else if (['generator', 'reactor', 'turret'].includes(kind)) group = battery(kind);
    else group = fighter(kind);
    group.add(brackets(letter ? 1.55 : kind === 'flak' ? 1.15 : 2.48));
    templates.set(key, group);
  }
  return templates.get(key)!.clone();
}
export function locked(mesh: Object3D, on: boolean) {
  const bracket = mesh.getObjectByName('lock');
  if (bracket) {
    bracket.visible = on;
    bracket.children.forEach((c) => ((c as Mesh).material = light));
  }
  mesh.userData.denial = 0;
}
export function denied(mesh: Object3D) {
  const bracket = mesh.getObjectByName('lock');
  if (bracket) {
    bracket.visible = true;
    bracket.children.forEach((c) => ((c as Mesh).material = amber));
  }
  mesh.userData.denial = 0.28;
}

const boltGeo = new OctahedronGeometry(1, 0);
export function shot() {
  const m = new Mesh(boltGeo, ice);
  m.scale.set(0.105, 0.105, 1.42);
  return m;
}
const overlay = (color: number) =>
  new MeshBasicMaterial({ color, side: DoubleSide, depthTest: false, depthWrite: false });
const mark = overlay(0xccfff5),
  shadow = overlay(0x1a263c),
  charged = overlay(0x61ffea);
export function reticle() {
  const g = new Group();
  const arc = new RingGeometry(0.43, 0.49, 14, 1, 0.31, 2.51);
  const border = new RingGeometry(0.38, 0.53, 14, 1, 0.28, 2.57);
  for (let i = 0; i < 2; i++) {
    for (const [geo, mat] of [
      [border, shadow],
      [arc, mark],
    ] as const) {
      const m = new Mesh(geo, mat);
      m.rotation.z = i * Math.PI;
      m.renderOrder = mat === mark ? 92 : 91;
      g.add(m);
    }
  }
  const point = new Mesh(new BoxGeometry(0.085, 0.085, 0.012), mark);
  point.renderOrder = 93;
  g.add(point);
  for (let i = 0; i < 6; i++) {
    const p = new Mesh(new BoxGeometry(0.065, 0.16, 0.016), charged);
    const a = (i - 2.5) * 0.32;
    p.position.set(Math.sin(a) * 0.7, -Math.cos(a) * 0.7, 0);
    p.rotation.z = a;
    p.renderOrder = 92;
    g.add(p);
  }
  return g;
}
export function aim(g: Object3D, active: boolean, count: number) {
  g.scale.setScalar(active ? 0.91 : 1);
  for (let i = 0; i < 6; i++) g.children[5 + i].visible = i < count;
}
