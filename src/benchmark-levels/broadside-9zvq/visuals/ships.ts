import { Group, Mesh } from 'three';
import { glyphOnCells } from '../../../engine/glyphs';
import { Shipyard, metal, randomStream, shipMesh, type Station } from './yard';

export const cyan = 0x49eaff,
  lava = 0xff6a30;
const ice = [0xc8d4df, 0xabbdd0, 0x485d74, 0x8794a4, 0x536278, 0x798a9f, 0x3c4a62, 0xafbacb];
const basalt = [0x644c63, 0x78505b, 0x2d2739, 0x493447, 0x3f354c, 0x473548, 0x2d283c, 0x664754];

function panel(yard: Shipyard, x: number, y: number, z: number, w: number, h: number, l: number, c: number) {
  yard.loft(
    x,
    y,
    z,
    [
      [-l / 2, w * 0.29, h * 0.36],
      [-l * 0.34, w / 2, h / 2],
      [l * 0.42, w / 2, h / 2],
      [l / 2, w * 0.42, h * 0.4],
    ],
    [c],
  );
}

// Bridge islands have a projecting glazed gallery, split radio aerials and a buried CIC.
function island(s: Shipyard, x: number, y: number, z: number, k: number, enemy: boolean) {
  const accent = enemy ? lava : cyan,
    armor = enemy ? 0x744957 : 0xc4cfd9,
    dark = enemy ? 0x302535 : 0x4c6176;
  for (let i = 0; i < 3; i++)
    panel(
      s,
      x,
      y + (i * 0.94 + 0.5) * k,
      z + i * 0.57 * k,
      (5.4 - i * 1.15) * k,
      1.25 * k,
      (9 - i * 1.75) * k,
      armor,
    );
  s.box(x, y + 3.6 * k, z + 1.3 * k, 3.7 * k, 1.2 * k, 3.2 * k, dark);
  s.box(x, y + 3.9 * k, z + 1.3 * k, 4.55 * k, 0.26 * k, 3.8 * k, accent, 1.3, false);
  panel(s, x, y + 4.28 * k, z + 1.3 * k, 4.9 * k, 0.58 * k, 4.4 * k, armor);
  for (let i = 0; i < 3; i++) {
    const h = (2.3 + i * 0.85) * k,
      xx = x + (i - 1) * 1.04 * k;
    s.box(xx, y + 4.5 * k + h / 2, z + 1.8 * k, 0.13 * k, h, 0.15 * k, dark);
    s.box(xx, y + 4.5 * k + h, z + 1.8 * k, 0.21 * k, 0.17 * k, 0.21 * k, accent, 2, false);
  }
  s.box(x, y + 6 * k, z + 2 * k, 3.4 * k, 0.15 * k, 0.15 * k, armor);
}

// Light and dark painted facets on the chamfer of a hull; these survive
// silhouette lighting and give a passing ship a readable construction scale.
function flankStamp(
  s: Shipyard,
  text: string,
  x: number,
  y: number,
  z: number,
  cell: number,
  side: number,
  color: number,
) {
  for (let k = 0; k < text.length; k++)
    for (const pixel of glyphOnCells(text[k])) {
      const yy = y + (3 - pixel.y) * cell,
        zz = z + (k * 6 + pixel.x) * cell * side;
      s.quad(
        [x, yy, zz],
        [x, yy + cell * 0.91, zz],
        [x, yy + cell * 0.91, zz + side * cell * 0.89],
        [x, yy, zz + side * cell * 0.89],
        color,
        1,
        false,
      );
    }
}

function engine(s: Shipyard, x: number, y: number, z: number, w: number, h: number, enemy: boolean) {
  const color = enemy ? lava : cyan;
  s.loft(
    x,
    y,
    z,
    [
      [-3, w * 1.15, h * 1.1],
      [-0.5, w, h],
      [0.1, w * 0.9, h * 0.83],
    ],
    [0x333042, 0x596073],
  );
  s.loft(
    x,
    y,
    z,
    [
      [0.12, w * 0.76, h * 0.66],
      [0.24, w * 0.72, h * 0.6],
    ],
    [color],
    2.1,
    false,
  );
  s.box(x, y, z + 0.26, w * 1.02, h * 0.48, 0.05, enemy ? 0xffe59f : 0xe0ffff, 2.7, false);
}

const capitals = new Map<string, ReturnType<Shipyard['geometry']>>();
export function capital(enemy: boolean, carrier: boolean, variant: number, close: boolean) {
  const key = [enemy, carrier, variant, close].join('/');
  if (!capitals.has(key)) {
    const r = randomStream(140 + variant * 31 + (enemy ? 190 : 0)),
      s = new Shipyard();
    const c = enemy ? basalt : ice,
      accent = enemy ? lava : cyan,
      dark = enemy ? 0x382938 : 0x33455b;
    const stations: Station[] = enemy
      ? [
          [-51, 0.18, 0.28, 1],
          [-37, 4.7, 1.6],
          [-15, 8.9, 3],
          [12, 10.6, 3.4],
          [35, 9.6, 3],
          [43, 7, 2.4],
        ]
      : [
          [-50, 2.5, 0.68],
          [-40, 6.6, 2.2],
          [-23, 8.2, 2.85],
          [24, 9.5, 3.1],
          [41, 8.2, 2.65],
          [46, 6.0, 2.3],
        ];
    s.loft(0, 0, 0, stations, c);
    // Transverse armor rafts, armored casemates and individually lit portholes.
    for (let j = 0; j < 13; j++) {
      const z = -35 + j * 5.9;
      let idx = 1;
      while (idx < stations.length - 1 && stations[idx][0] < z) idx++;
      const [za, wa, ha] = stations[idx - 1],
        [zb, wb, hb] = stations[idx],
        t = (z - za) / (zb - za);
      const w = wa + (wb - wa) * t,
        h = ha + (hb - ha) * t;
      for (const side of [-1, 1]) {
        const plate = c[(j + variant) % 3 === 0 ? 1 : 0];
        if (!close && j % 2 === 1) continue;
        panel(s, side * w * 0.8, h * 0.38, z, w * 0.52, h * 1.04, 5.5, plate);
        s.box(side * w * 1.055, h * 0.4, z - 0.12, 0.09, 0.16, 4.55, accent, 0.98, false);
        // Black lightwell makes even the tiny windows read in bright sectors.
        s.box(side * w * 1.053, h * 0.66, z, 0.11, 0.35, 3.7, dark);
        for (let row = 0; row < (close ? 2 : 1); row++)
          for (let n = 0; n < (close ? 6 : 3); n++) {
            if (r() < 0.24) continue;
            s.box(
              side * w * 1.07,
              h * (0.64 - row * 0.19),
              z - 1.6 + n * 0.6,
              0.07,
              0.11,
              0.19 + r() * 0.21,
              enemy ? 0xffae61 : 0xc2f5ff,
              1.6,
              false,
            );
          }
        if (j % 2 === 0) {
          panel(s, side * w * 0.79, h * 0.97, z, 2.12, 0.92, 3.1, dark);
          for (const barrel of [-0.55, 0.55])
            s.box(side * (w * 0.8 + 1.8), h * 1.13, z + barrel, 4.5, 0.32, 0.34, plate);
        }
        if (!carrier) panel(s, side * w * 0.53, h * 0.98, z, 2.3, 0.22, 4.9, plate);
        if (!close) continue;
        // Keel heat exchangers: broken plating, bright seams, louver teeth.
        const hx = side * w * 0.44;
        panel(s, hx, -h + 0.03, z, 3.4, 0.73, 5.6, j % 3 === 0 ? c[4] : c[3]);
        s.box(hx, -h - 0.36, z, 1.53, 0.085, 3.84, dark);
        for (let fin = 0; fin < 4; fin++) s.box(hx, -h - 0.45, z - 1.4 + fin * 0.92, 1.23, 0.16, 0.31, c[1]);
        if (j % 3 !== 1) s.box(hx + side * 1.09, -h - 0.36, z, 0.15, 0.09, 3.89, accent, 0.96, false);
        // Alternating dark service hatches and splayed armor buttresses on the belt.
        const bx = side * (w + 0.31);
        s.box(bx, -h * 0.18, z, 1.18, h * 0.77, 4.83, dark);
        for (let stripe = 0; stripe < 3; stripe++)
          s.box(bx + side * 0.6, -h * 0.17, z - 1.54 + stripe * 0.68, 0.055, h * 0.39, 0.19, c[3]);
        s.box(bx + side * 0.62, -h * 0.38, z + 0.9, 0.06, 0.16, 1.14, accent, 1, false);
        if (j === 6 || j === 10)
          flankStamp(
            s,
            j === 6 ? (enemy ? 'V9' : 'R7') : '03',
            bx + side * 0.65,
            -h * 0.08,
            z - 0.62,
            0.139,
            side,
            0xe2cfc1,
          );
      }
    }
    if (carrier) {
      s.loft(
        0,
        3.0,
        0,
        [
          [-44, 3.7, 0.27],
          [-36, 6.6, 0.34],
          [35, 6.6, 0.34],
          [43, 5.9, 0.34],
        ],
        [0x59677e],
      );
      for (const side of [-1, 1]) {
        s.box(side * 3.0, 3.37, 1, 0.13, 0.025, 76, 0xf1deac);
        for (let j = 0; j < 22; j++) {
          const z = -37 + j * 3.5;
          s.box(side * 5.2, 3.38, z, 0.48, 0.045, 0.27, cyan, 2, false);
          if (j % 2 === 0) s.box(side * 3.7, 3.38, z, 1.17, 0.03, 0.12, 0xdddbc9);
        }
      }
      for (let j = 0; j < 20; j++) s.box(0, 3.38, -37 + j * 3.9, 0.2, 0.026, 1.7, 0xf3e7cb);
      island(s, -6.85, 2.2, -15, 1.15, false);
      // Catapult shuttle groove and alternating steel panels on the flight deck.
      s.box(0.49, 3.37, 0, 0.235, 0.032, 76, 0x283646);
      for (let j = 0; close && j < 21; j++) {
        const z = -35 + j * 3.48;
        for (const side of [-1, 1]) {
          s.box(side * 2.04, 3.371, z, 2.82, 0.018, 0.044, 0x334052);
          s.box(side * 4.57, 3.39, z + 0.64, 1.35, 0.025, 2.52, j % 3 ? 0x56677a : 0x4e5d71);
          s.box(side * 2.56, 3.395, z - 0.27, 0.55, 0.02, 0.08, 0xbfc1b5);
          for (let k = 0; k < 2; k++) s.box(side * (1.08 + 0.22 * k), 3.393, z, 0.12, 0.021, 0.09, 0xd8d5bf);
        }
        if (j % 4 === 0) {
          s.quad(
            [-1.12, 3.4, z],
            [0, 3.4, z - 0.82],
            [0, 3.4, z - 0.54],
            [-1.12, 3.4, z + 0.28],
            0xf3d79b,
            1,
            false,
          );
          s.quad(
            [0, 3.4, z - 0.82],
            [1.12, 3.4, z],
            [1.12, 3.4, z + 0.28],
            [0, 3.4, z - 0.54],
            0xf3d79b,
            1,
            false,
          );
        }
      }
      for (let j = 0; j < 2; j++)
        for (const cell of glyphOnCells(j ? '7' : '0')) {
          s.box((j * 6 + cell.x - 5) * 0.35, 3.4, 31 + cell.y * 0.43, 0.32, 0.028, 0.37, 0xffe4aa);
        }
    } else {
      island(s, 0, 2.8, variant % 2 ? 12 : -3, enemy ? 1.26 : 1.05, enemy);
      panel(s, 0, 3.45, -20, 4.5, 1.3, 24, c[1]);
      for (let j = 0; j < 9; j++) s.box(0, 4.14, -26 + j * 1.4, 2.85, 0.09, 0.59, dark);
    }
    if (enemy && variant === 1) {
      // Raked, blade-shaped signal vanes distinguish the escort carriers in profile.
      for (const side of [-1, 1]) {
        s.loft(
          side * 5.1,
          2,
          6,
          [
            [-11, 0.2, 0.43],
            [-3, 0.46, 2.6, 2.3],
            [4, 0.37, 4.9, 4.4],
            [7, 0.21, 5.6, 5.1],
          ],
          c,
        );
        s.box(side * 5.1, 11.8, 12.7, 0.57, 0.32, 0.73, lava, 1.65, false);
      }
    } else if (!enemy && !carrier && variant === 1) {
      s.loft(
        0,
        2.25,
        -33,
        [
          [-4, 7.75, 0.93],
          [-1.9, 13.4, 1.85],
          [2.5, 13.4, 1.71],
          [5, 7.8, 1.13],
        ],
        c,
      );
      for (const side of [-1, 1]) s.box(side * 12.75, 3.18, -32, 0.48, 0.25, 3.3, cyan, 1.8, false);
    }
    for (const side of [-1, 1]) {
      const x = side * (enemy ? 9.2 : 7.8);
      // The black ships carry blade-like sponsons that project ahead of the bow.
      s.loft(
        x,
        -0.8,
        0,
        enemy
          ? [
              [-47, 0.18, 0.3, 2],
              [-22, 1.6, 1],
              [12, 2.1, 2.5],
              [43, 2.5, 2.3],
              [48, 2, 1.8],
            ]
          : [
              [-15, 0.38, 0.7],
              [1, 2.6, 2.6],
              [36, 3.3, 3.1],
              [46, 2.8, 2.2],
            ],
        c,
      );
      for (let j = 0; j < 8; j++) {
        const z = 4 + j * 4.4;
        s.box(x + side * 2.25, 1.28, z, 0.28, 0.28, 3.0, accent, 1.5, false);
      }
      engine(s, x, -0.7, enemy ? 48 : 46, enemy ? 1.85 : 2.6, 1.7, enemy);
      engine(s, side * 2.8, 0, enemy ? 43 : 46, 2.45, 1.95, enemy);
    }
    capitals.set(key, s.geometry());
  }
  return new Mesh(capitals.get(key)!, metal);
}

export const flagshipCenter = { x: 44, y: 0, z: -906 };
export function flagship() {
  const group = new Group();
  const keel = new Shipyard();
  keel.loft(
    0,
    -7,
    0,
    [
      [-179, 6, 2],
      [-145, 23, 5],
      [-88, 30, 6],
      [83, 31, 6],
      [155, 21, 5],
      [167, 13, 4],
    ],
    basalt,
  );
  for (let i = 0; i < 39; i++) {
    const z = -132 + i * 7;
    keel.box(0, -0.85, z, 27, 0.4, 6.65, i % 3 === 0 ? 0x685161 : 0x50404c);
    keel.box(0, -0.61, z, 4.6, 0.09, 5.0, 0x362e42);
    for (let k = 0; k < 5; k++) keel.box(0, -0.51, z - 1.9 + k * 0.93, 3.86, 0.16, 0.32, 0x645565);
    for (const side of [-1, 1]) {
      keel.box(side * 4.0, -0.58, z - 1.2, 2.2, 0.19, 2.6, 0x76606c);
      keel.box(side * 11.9, -0.56, z + 0.6, 1.7, 0.21, 3.4, 0x594052);
    }
    for (const side of [-1, 1]) {
      keel.box(side * 8.7, -0.58, z, 0.42, 0.18, 5.8, lava, 1.35, false);
      keel.box(side * 6.6, -0.56, z + 2.1, 2.1, 0.16, 0.38, 0xbf9a76);
    }
  }
  group.add(shipMesh(keel));
  for (const side of [-1, 1]) {
    const s = new Shipyard();
    s.loft(
      0,
      0,
      0,
      [
        [-181, 0.45, 1.2, 1],
        [-148, 6.8, 6.4],
        [-104, 11, 10],
        [-48, 14.5, 12],
        [75, 14.5, 11],
        [133, 13, 9],
        [163, 10, 7],
      ],
      basalt,
    );
    for (let i = 0; i < 22; i++) {
      const z = -113 + i * 11.5,
        w = Math.min(1, (z + 165) / 99, (189 - z) / 53);
      panel(s, 0, 8.8 * w, z, 23 * w, 5.8, 10.9, i % 3 ? 0x6e5169 : 0x875b69);
      for (const dir of [-1, 1]) {
        const x = dir * 13.8 * w;
        s.box(x, 1.4, z, 1.8, 2.4, 10.4, 0x392d40);
        s.box(x + dir * 0.95, 1.7, z, 0.26, 0.54, 9.6, lava, 1.65, false);
        for (let j = 0; j < 5; j++)
          s.box(x + dir * 0.97, 4.2, z - 3.7 + j * 1.62, 0.23, 0.36, 0.62, 0xffbe78, 1.45, false);
      }
      // Removable radiator cassettes alternate with survey plates on the trench walls.
      const inner = -side,
        wall = inner * (14.5 * w + 0.05);
      s.box(wall, 4.2, z, 2.35, 4.1, 8.45, 0x483949);
      s.box(wall + inner * 1.22, 4.2, z, 0.13, 2.94, 6.8, 0x302c3b);
      if (i % 4 === 0) {
        flankStamp(s, '0' + (i % 9), wall + inner * 1.31, 4.2, z - 1.9 * inner, 0.36, inner, 0xce977f);
      } else {
        for (let k = 0; k < 6; k++)
          s.box(wall + inner * 1.33, 4.3, z - 2.75 + k * 1.1, 0.33, 2.0, 0.34, 0x8f6c70);
      }
      s.loft(
        wall,
        -0.89,
        z - 4.73,
        [
          [-0.7, 0.27, 3.7],
          [0, 1.52, 4.8],
          [0.8, 0.62, 4.3],
        ],
        [0x8c6870],
      );
      if (i % 3 === 1) {
        panel(s, 0, 12 * w, z, 7.3, 3.6, 7.6, 0x473846);
        for (const dz of [-1.1, 1.1]) s.box(side * 4.6, 13.9 * w, z + dz, 11, 0.7, 0.8, 0x8d6064);
      }
    }
    island(s, side * 2, 9, 68, 2.5, true);
    engine(s, 0, 0, 164, 9, 5.8, true);
    const wing = shipMesh(s);
    wing.position.x = side * 30;
    group.add(wing);
  }
  group.position.set(flagshipCenter.x, flagshipCenter.y, flagshipCenter.z);
  return group;
}
