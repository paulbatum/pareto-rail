import { Color, MeshBasicMaterial } from 'three';

export const ice = 0x7eefff;
export const frost = 0xd1f2ff;
export const gold = 0xffbe72;
export const hot = 0xff6342;
export const crimson = 0xff275a;
export const plum = 0xb41780;
export const ink = 0x100c20;

export type ShipPalette = {
  top: number; flank: number; shadow: number; bevel: number;
  panels: number[]; radiator: number; stripe: number; light: number; core: number;
};

export const allied: ShipPalette = {
  top: 0x9aabbf, flank: 0x49566e, shadow: 0x242336, bevel: 0x9c8caa,
  panels: [0xbdc9d6, 0xacb9c9, 0x8292a8, 0x757e96, 0x67748f],
  radiator: 0x1c2337, stripe: 0x47acc8, light: ice, core: frost,
};

export const hostile: ShipPalette = {
  top: 0x312037, flank: 0x25152a, shadow: 0x100c1b, bevel: 0x634059,
  panels: [0x321e32, 0x3b253a, 0x261928, 0x4a2b3c, 0x382030],
  radiator: 0x120d1b, stripe: 0x9e4541, light: hot, core: gold,
};

export const solid = (color: number, intensity = 1) =>
  new MeshBasicMaterial({ color: new Color(color).multiplyScalar(intensity) });
