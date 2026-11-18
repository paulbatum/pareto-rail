import { Color, SRGBColorSpace } from 'three';

// Strandline's palette is three ideas and one intruder:
//   water   — clear blue-green lit from above, shading to deep blue with distance
//   animal  — the jellyfish's own bioluminescence: green into gold
//   player  — warm sunlight: white-gold, the light from above made into a weapon
//   sickness — the only sour note: the violet of the parasites
// Colors are authored as display (sRGB) values and converted once.

export const srgb = (r: number, g: number, b: number) => new Color().setRGB(r, g, b, SRGBColorSpace);
export const hdr = (color: Color, gain: number) => color.clone().multiplyScalar(gain);

export const WATER_TOP = srgb(0.15, 0.62, 0.62);
export const WATER_MID = srgb(0.035, 0.3, 0.43);
export const WATER_DEEP = srgb(0.016, 0.12, 0.3);
export const WATER_ABYSS = srgb(0.008, 0.045, 0.17);
export const SUN_GLOW = srgb(0.72, 0.98, 0.84);

export const JELLY_GREEN = srgb(0.36, 1.0, 0.56);
export const JELLY_GOLD = srgb(1.0, 0.86, 0.36);
export const JELLY_CORE = srgb(0.88, 1.0, 0.7);

export const SICK_VIOLET = srgb(0.68, 0.3, 1.0);
export const SICK_MAGENTA = srgb(1.0, 0.3, 0.84);
export const BRUISE = srgb(0.3, 0.17, 0.42);
export const BRUISE_LIGHT = srgb(0.5, 0.33, 0.66);
export const BRUISE_DARK = srgb(0.17, 0.09, 0.26);

export const PLAYER_WHITE = srgb(1.0, 0.98, 0.9);
export const PLAYER_GOLD = srgb(1.0, 0.86, 0.5);

/** Reticle and lock markers warm from sunlight white toward the animal's own green-gold. */
export const LOCK_GRADIENT = [PLAYER_WHITE, PLAYER_GOLD, JELLY_CORE] as const;

export const LETTER_PLATE = srgb(0.03, 0.14, 0.2);
