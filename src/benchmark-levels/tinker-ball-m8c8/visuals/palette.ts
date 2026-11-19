import {
  Color,
  MeshBasicMaterial,
  MeshStandardMaterial,
  type MeshStandardMaterialParameters,
} from 'three';

// Warm craft-workshop palette: honeyed tabletop wood, vivid painted supplies,
// warm brass lamp accents, and glossy pitch-black adhesive glue cores.
export const STUDIO_DUSK = new Color(0x21150e);
export const WOOD_LIGHT = new Color(0xd89f62);
export const WOOD_MID = new Color(0xb5763c);
export const WOOD_DARK = new Color(0x6e4321);
export const SCRATCH_CREAM = new Color(0xf6dfb8);
export const CUTTING_MAT = new Color(0x246a5d);
export const CUTTING_GRID = new Color(0x9ce2cf);

export const LAMP_BRASS = new Color(0xd9a84e);
export const LAMP_ENAMEL = new Color(0x2e6f5e);
export const LAMP_BULB = new Color(0xfff1c9);

// Vibrant clean craft-supply colors (read clearly even with bloom at 0)
export const CORAL_RED = new Color(0xef476f);
export const SUN_YELLOW = new Color(0xffd166);
export const SKY_TEAL = new Color(0x18a4bc);
export const MINT_GREEN = new Color(0x06d6a0);
export const BUBBLE_PINK = new Color(0xff8fab);
export const TANGERINE = new Color(0xff8c42);
export const LAVENDER = new Color(0x9b72cf);
export const CREAM_WHITE = new Color(0xfbf6eb);
export const KRAFT_TAN = new Color(0xcfa06e);
export const BIRCH_WOOD = new Color(0xe8c897);
export const SILVER_METAL = new Color(0xd8e0e6);
export const GLASS_TINT = new Color(0xb9ecec);

// Dark glue monster materials
export const GLUE_TAR = new Color(0x120d16);
export const GLUE_RING = new Color(0xff5282);
export const GLUE_AMBER = new Color(0xffa62b);
export const LOCK_GOLD = new Color(0xffe94d);
export const LOCK_MINT = new Color(0x38ffbe);
export const DENY_CRIMSON = new Color(0xff2a3c);

export const SUPPLY_COLORS = [
  CORAL_RED,
  SUN_YELLOW,
  SKY_TEAL,
  MINT_GREEN,
  BUBBLE_PINK,
  TANGERINE,
  LAVENDER,
] as const;

export function hdr(color: Color, intensity: number): Color {
  return color.clone().multiplyScalar(intensity);
}

export type Rng = () => number;

export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Shared material pool keyed by tag so hundreds of supply parts share a tiny
// set of compiled shaders/materials (fast under WebGPU and zero-leak under perf gates).
const standardPool = new Map<string, MeshStandardMaterial>();
const basicPool = new Map<string, MeshBasicMaterial>();

export function sharedStandardMaterial(
  key: string,
  params: MeshStandardMaterialParameters,
): MeshStandardMaterial {
  let mat = standardPool.get(key);
  if (!mat) {
    mat = new MeshStandardMaterial({
      roughness: 0.55,
      metalness: 0.08,
      ...params,
    });
    standardPool.set(key, mat);
  }
  return mat;
}

export function sharedBasicMaterial(key: string, color: Color | number, opacity = 1): MeshBasicMaterial {
  let mat = basicPool.get(key);
  if (!mat) {
    mat = new MeshBasicMaterial({
      color,
      transparent: opacity < 1,
      opacity,
    });
    basicPool.set(key, mat);
  }
  return mat;
}
