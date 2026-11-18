import { Color, Group } from 'three';
import { point, tau, Tissue } from './tissue';

const ink = new Color(0x261035),
  shell = new Color(0x8146a7),
  iris = new Color(0xff85fd).multiplyScalar(1.26);
const lilac = new Color(0xd49bf3),
  plum = new Color(0x602277),
  pearl = new Color(0xffe0ef).multiplyScalar(1.55);

export function parasite(kind: string) {
  const body = new Tissue(),
    fins = new Tissue(),
    eggs = new Tissue(),
    group = new Group();
  const parent = kind === 'parent',
    roe = kind === 'roe',
    veil = kind === 'veil',
    larva = kind === 'brood';
  const size = parent ? 2.85 : larva ? 0.78 : 1;
  // A ventral eye is shared across the colony. The carapace and appendages
  // around it distinguish a hooked amphipod, a swimming fan and an egg carrier.
  const width = roe ? 1.13 : veil ? 0.51 : 0.73,
    length = roe ? 1.05 : veil ? 0.84 : 1.34;
  body.pearl(0, 0, 0, width, length, 0.57, ink, 24, 16);
  for (let i = 0; i < 5; i++) {
    const p = (i - 2) * 0.33 * length,
      w = width * Math.sqrt(1 - (p / (length * 1.06)) ** 2);
    body.pearl(0, p, 0.22, w, 0.25 * length, 0.43, i % 2 ? shell : plum, 18, 8);
    const stripe = (t: number) =>
      point(
        w * 0.9 * Math.cos(t * Math.PI),
        p + 0.12 * Math.sin(t * Math.PI),
        0.28 + 0.43 * Math.sin(t * Math.PI),
      );
    body.cord(
      stripe,
      () => 0.045,
      () => lilac,
      18,
      4,
    );
  }
  body.pearl(0, 0.37 * length, 0.6, 0.4, 0.32, 0.13, ink);
  body.pearl(0, 0.37 * length, 0.72, 0.24, 0.22, 0.12, iris);
  body.pearl(-0.055, 0.37 * length + 0.05, 0.83, 0.08, 0.08, 0.05, pearl);
  for (const side of [-1, 1]) {
    if (veil || larva) {
      fins.sheet(
        20,
        12,
        (u, t) => {
          const r = (0.25 + 1.65 * Math.sin(t * Math.PI) ** 0.7) * u;
          return point(
            side * (0.32 + r * (1 + 0.16 * Math.sin(t * 24))),
            0.55 + 1.28 * r - r * t * 1.9 - t * 1.05,
            0.17 * Math.sin(u * 5 + t * 3),
          );
        },
        (u, t) => shell.clone().lerp(iris, (0.25 + 0.6 * Math.cos(t * 9 * Math.PI) ** 8) * u),
      );
    } else if (roe) {
      for (let i = 0; i < 6; i++) {
        const y = 0.45 - i * 0.27,
          x = side * (0.85 + 0.19 * Math.sin(i * 0.6));
        eggs.pearl(x, y, 0.1, 0.36, 0.41, 0.34, plum);
        eggs.pearl(x, y, 0.34, 0.21, 0.23, 0.16, iris);
        eggs.pearl(x - 0.04, y + 0.07, 0.49, 0.065, 0.065, 0.04, pearl, 7, 4);
      }
    }
    for (let j = 0; j < (parent ? 7 : 3); j++) {
      const y = 0.55 - j * 0.33;
      const reach = parent ? 1.7 : veil ? 0.66 : 1.18;
      const limb = (t: number) =>
        point(
          side * (0.36 + reach * Math.sin(t * 2.55) + 0.16 * j * t),
          y + (0.84 - j * 0.24) * t + Math.sin(t * Math.PI) * 0.25,
          0.15 + 0.33 * t * t,
        );
      fins.cord(
        limb,
        (t) => 0.13 * (1 - 0.93 * t),
        (t) => shell.clone().lerp(lilac, t),
        16,
        6,
      );
    }
    const hook = (t: number) =>
      point(
        side * (0.32 + Math.sin(t * 2.8) * 0.72),
        0.66 + t * 1.03 + 0.45 * Math.sin(t * 3.5),
        0.18 + 0.37 * t,
      );
    body.cord(
      hook,
      (t) => (parent ? 0.22 : 0.14) * (1 - 0.94 * t),
      (t) => plum.clone().lerp(iris, t),
      22,
      6,
    );
  }
  if (parent) {
    for (let i = 0; i < 8; i++) {
      const a = (tau * i) / 8;
      body.pearl(0.68 * Math.cos(a), 0.96 * Math.sin(a) - 0.13, 0.55, 0.17, 0.21, 0.15, iris);
    }
  }
  const mantle = body.mesh(),
    limbs = fins.mesh();
  group.add(mantle, limbs);
  group.scale.setScalar(size);
  if (roe) {
    const sacs = eggs.mesh();
    sacs.name = 'egg-sacs';
    group.add(sacs);
  }
  return group;
}

export function webLobe(lobe: number) {
  const web = new Tissue(),
    a0 = (lobe * tau) / 3 + 0.15;
  const silk = (a: number, r: number) =>
    point(r * Math.cos(a) * 1.17, r * Math.sin(a) * 0.92, 2.1 + 2.0 * (1 - r / 8));
  for (let j = 0; j < 7; j++) {
    const a = a0 + (j * tau) / 18;
    web.cord(
      (t) => silk(a + 0.04 * Math.sin(t * 7 + j) * t, 0.6 + t * 7.8),
      (t) => 0.11 - 0.045 * t,
      (t) => shell.clone().lerp(lilac, t),
      18,
      5,
    );
    for (let ring = 0; ring < 4 && j < 6; ring++) {
      const r = 1.9 + ring * 1.43 + 0.16 * Math.sin(j + lobe);
      web.cord(
        (t) => silk(a + (t * tau) / 18, r - 0.54 * Math.sin(t * Math.PI)),
        () => 0.075,
        () => (ring % 2 ? shell : lilac),
        10,
        4,
      );
      const p = silk(a, r);
      web.pearl(p.x, p.y, p.z, 0.17, 0.16, 0.14, iris, 7, 5);
    }
  }
  return web.mesh();
}
