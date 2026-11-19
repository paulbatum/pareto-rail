import { Color } from 'three';

// Nebula backdrop: cosmic plum void backlit by a huge magenta-and-gold nebula.
export const SPACE_VOID = new Color(0x09040e);
export const NEBULA_DEEP = new Color(0x1c0824);
export const NEBULA_MAGENTA = new Color(0xd8288a);
export const NEBULA_ROSE = new Color(0xff52a8);
export const NEBULA_GOLD = new Color(0xffb844);
export const NEBULA_AMBER = new Color(0xff7e26);

// Friendly fleet: ice-white armor, steel shadows, electric cyan engines & fire.
export const FRIENDLY_HULL = new Color(0xdcebf7);
export const FRIENDLY_TRIM = new Color(0x88a5c0);
export const FRIENDLY_KEEL = new Color(0x3a4e66);
export const CYAN = new Color(0x36e6ff);
export const CYAN_BRIGHT = new Color(0x98f6ff);
export const ICE_WHITE = new Color(0xf2fbff);

// Enemy fleet: obsidian armor streaked with molten orange, firing crimson.
export const ENEMY_OBSIDIAN = new Color(0x1f1c28);
export const ENEMY_ARMOR = new Color(0x302b3d);
export const ENEMY_EDGE = new Color(0x524864);
export const MOLTEN_ORANGE = new Color(0xff6b16);
export const MOLTEN_GOLD = new Color(0xffb838);
export const CRIMSON = new Color(0xff1e42);
export const CRIMSON_HOT = new Color(0xff5a6e);

// Lock gradient (1..6 locks): ice-cyan stepping up to radiant solar gold.
export const LOCK_COLORS = [
  new Color(0x36e6ff),
  new Color(0x66f0ff),
  new Color(0xaef8ff),
  new Color(0xffe07d),
  new Color(0xffb844),
  new Color(0xffffff),
];

export const DENY_CRIMSON = new Color(0xff2038);

/** Multiplies a color into HDR range (> 1.0) so WebGPU bloom picks up thin accents. */
export function hdr(color: Color, intensity = 1.6): Color {
  return color.clone().multiplyScalar(intensity);
}
