import { Color } from 'three';

// Two fleets, one backlight. Sides read by color before they read by shape:
// the player's fleet is ice-white with cyan engines and cyan fire; the enemy
// is obsidian streaked with molten orange, firing crimson. The nebula behind
// everything is magenta and gold, and it rims every hull.
export const ICE = new Color(0.8, 0.9, 1.0);
export const FROST = new Color(0.52, 0.62, 0.74);
export const CYAN = new Color(0.2, 0.86, 1.0);
export const DEEP_CYAN = new Color(0.04, 0.34, 0.62);
export const OBSIDIAN = new Color(0.011, 0.009, 0.017);
export const BASALT = new Color(0.026, 0.021, 0.034);
export const MOLTEN = new Color(1.0, 0.4, 0.06);
export const EMBER = new Color(1.0, 0.2, 0.04);
export const CRIMSON = new Color(1.0, 0.07, 0.14);
export const MAGENTA = new Color(0.92, 0.12, 0.6);
export const GOLD = new Color(1.0, 0.7, 0.24);
export const WHITE_HOT = new Color(1.0, 0.94, 0.82);
export const VOID = new Color(0.016, 0.01, 0.03);
export const DENY = new Color(1.0, 0.05, 0.1);

// Locks charge cyan → ice → nebula gold: the sixth lock is a full battery.
export const LOCK_GRADIENT = [CYAN, ICE, GOLD] as const;

// The nebula's heart, as a direction from anywhere in the battle. Hull
// shading, the sky dome, and the final pull-out all agree on it.
export const NEBULA_DIRECTION = { x: -0.2, y: 0.34, z: -0.92 } as const;

export function hdr(color: Color, intensity: number) {
  return color.clone().multiplyScalar(intensity);
}
