import { Color } from 'three';

// Spine: the level's whole palette. The sky does the colouring; hardware is
// utilitarian — white paneling, hazard orange, carbon — and only ever takes
// the colour of the light it is in. Nothing here is neon.

// ---- our hardware -------------------------------------------------------------
export const HULL_WHITE = new Color(0xe8ebee);
export const PANEL_GREY = new Color(0x9aa3ab);
export const CARBON = new Color(0x15181c);
export const HAZARD = new Color(0xff6a00);
export const HAZARD_HOT = new Color(1.0, 0.42, 0.06); // multiply for HDR lamps
export const LAMP_WARM = new Color(1.0, 0.86, 0.66);
export const TRACER = new Color(1.0, 0.62, 0.22);
export const TRACER_CORE = new Color(1.0, 0.93, 0.8);

// ---- the wreckers ---------------------------------------------------------------
// Salvage red, sun-bleached bone edging, soot. Every one carries a hot sensor
// eye, which is the only part of them that blooms.
export const WRECK_RED = new Color(0xb5281c);
export const WRECK_RUST = new Color(0x6e1d14);
export const WRECK_DARK = new Color(0x231614);
export const BONE = new Color(0xe9dcae);
export const GUNMETAL = new Color(0x4a4f57);
export const TILE_WHITE = new Color(0xd9d5cc);
export const EYE_HOT = new Color(1.0, 0.2, 0.07);
export const DENY_RED = new Color(1.0, 0.1, 0.06);

// ---- planet ---------------------------------------------------------------------
export const OCEAN = new Color(0.02, 0.085, 0.24);
export const CLOUD_TOP = new Color(0.62, 0.65, 0.7);
export const CLOUD_SHADOW = new Color(0.2, 0.27, 0.42);
export const LIMB_GLOW = new Color(0.32, 0.6, 1.0);

export function hdr(color: Color, intensity: number) {
  return color.clone().multiplyScalar(intensity);
}

// ---- the sky, by altitude ---------------------------------------------------------
// One row per moment in the climb (bars). Everything atmospheric is read from
// this table: sky gradient, fog, how much planet shows, starlight, the three
// lights, and how much air there is left to carry smoke and drag sparks.
export type SkyKey = {
  bar: number;
  zenith: number;
  horizon: number;
  fog: number;
  fogDensity: number;
  /** 0 inside the weather (no ground visible) → 1 planet fully visible. */
  planet: number;
  /** Horizon dip below level, degrees. Grows with altitude; this is the curve of the world. */
  dip: number;
  /** Cloud cover bias on the planet: 1 solid overcast → 0 broken systems. */
  overcast: number;
  stars: number;
  /** Thin blue atmosphere line on the limb. */
  limbGlow: number;
  storm: number;
  sun: number;
  hemiSky: number;
  hemiGround: number;
  hemi: number;
  /** 1 sea-level air → 0 vacuum. */
  air: number;
};

export const SKY_KEYS: SkyKey[] = [
  { bar: 0, zenith: 0x1c2026, horizon: 0x353b42, fog: 0x2f353c, fogDensity: 0.0125, planet: 0, dip: 0, overcast: 1, stars: 0, limbGlow: 0, storm: 1, sun: 0.0, hemiSky: 0x8f9aa6, hemiGround: 0x3a4048, hemi: 1.5, air: 1 },
  { bar: 4, zenith: 0x181b21, horizon: 0x30363d, fog: 0x2a3037, fogDensity: 0.014, planet: 0, dip: 0, overcast: 1, stars: 0, limbGlow: 0, storm: 1, sun: 0.0, hemiSky: 0x8a95a2, hemiGround: 0x363c44, hemi: 1.4, air: 1 },
  { bar: 7.2, zenith: 0x3d444c, horizon: 0x5b636b, fog: 0x555d65, fogDensity: 0.017, planet: 0, dip: 0, overcast: 1, stars: 0, limbGlow: 0, storm: 0.8, sun: 0.0, hemiSky: 0xaab4bf, hemiGround: 0x59616a, hemi: 1.7, air: 1 },
  { bar: 7.95, zenith: 0xa4acb5, horizon: 0xb6bec6, fog: 0xadb5bd, fogDensity: 0.04, planet: 0, dip: 0, overcast: 1, stars: 0, limbGlow: 0, storm: 0.25, sun: 0.4, hemiSky: 0xe6ebf0, hemiGround: 0xb4bcc4, hemi: 2.0, air: 1 },
  { bar: 8.2, zenith: 0x1f66cc, horizon: 0xa6cdf0, fog: 0xb8d6f0, fogDensity: 0.0016, planet: 1, dip: 1.2, overcast: 1, stars: 0, limbGlow: 0, storm: 0, sun: 2.6, hemiSky: 0x9cc4f0, hemiGround: 0xdfe6ee, hemi: 1.5, air: 0.9 },
  { bar: 12, zenith: 0x174fb4, horizon: 0x8ab8ec, fog: 0x9cc3ee, fogDensity: 0.0006, planet: 1, dip: 6, overcast: 0.55, stars: 0, limbGlow: 0.1, storm: 0, sun: 2.9, hemiSky: 0x7fb0ea, hemiGround: 0xcfdcea, hemi: 1.25, air: 0.6 },
  { bar: 16, zenith: 0x08124a, horizon: 0x3565cc, fog: 0x3565cc, fogDensity: 0.00015, planet: 1, dip: 13, overcast: 0.2, stars: 0.3, limbGlow: 0.55, storm: 0, sun: 3.2, hemiSky: 0x3a5fb8, hemiGround: 0xa9c4e6, hemi: 0.85, air: 0.15 },
  { bar: 20, zenith: 0x010207, horizon: 0x06102e, fog: 0x06102e, fogDensity: 0, planet: 1, dip: 20, overcast: 0.05, stars: 1, limbGlow: 1, storm: 0, sun: 3.4, hemiSky: 0x0c1430, hemiGround: 0x7fa6e0, hemi: 0.62, air: 0 },
  { bar: 32, zenith: 0x010207, horizon: 0x050c24, fog: 0x050c24, fogDensity: 0, planet: 1, dip: 26, overcast: 0, stars: 1, limbGlow: 1, storm: 0, sun: 3.4, hemiSky: 0x0c1430, hemiGround: 0x7fa6e0, hemi: 0.6, air: 0 },
];
