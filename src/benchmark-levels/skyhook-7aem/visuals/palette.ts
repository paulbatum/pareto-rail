import { Color } from 'three';

// Utilitarian hard-aerospace hardware palette — matte white ceramic paneling,
// primer/gunmetal structure, international hazard orange, Kapton thermal foil,
// tungsten work lamps. Zero neon.

export const CERAMIC_WHITE = new Color(0xeaeef3);
export const PRIMER_GREY = new Color(0xb4bec9);
export const STEEL_GREY = new Color(0x5c6673);
export const GUNMETAL = new Color(0x282f38);
export const CARBON_DARK = new Color(0x141920);
export const HAZARD_ORANGE = new Color(0xff5a14);
export const AMBER_WARNING = new Color(0xf5a623);
export const TUNGSTEN_WHITE = new Color(0xfff3de);
export const FOIL_GOLD = new Color(0xc79434);
export const SIGNAL_RED = new Color(0xd92b22);

// Lock charge gradient: crisp tungsten white -> amber -> intense hazard orange on 6-lock.
export const LOCK_GRADIENT = [
  new Color(0xeaf0f6),
  new Color(0xffdfad),
  new Color(0xf5a623),
  new Color(0xff5a14),
];

export function hdr(color: Color, multiplier: number) {
  return color.clone().multiplyScalar(multiplier);
}

export type SkyStop = {
  time: number;
  zenith: Color;
  mid: Color;
  horizon: Color;
  fog: Color;
  fogDensity: number;
  sunColor: Color;
  sunIntensity: number;
  ambientSky: Color;
  ambientGround: Color;
  ambientIntensity: number;
  starOpacity: number;
};

export const SKY_STOPS: SkyStop[] = [
  {
    time: 0,
    zenith: new Color(0x3a4450),
    mid: new Color(0x4f5b68),
    horizon: new Color(0x6b7784),
    fog: new Color(0x4f5a66),
    fogDensity: 0.0052,
    sunColor: new Color(0xd8e0ea),
    sunIntensity: 1.35,
    ambientSky: new Color(0x7c8a98),
    ambientGround: new Color(0x2d353e),
    ambientIntensity: 0.95,
    starOpacity: 0,
  },
  {
    time: 12.5,
    zenith: new Color(0x5d6e80),
    mid: new Color(0x7e90a2),
    horizon: new Color(0xa5b5c4),
    fog: new Color(0x8899aa),
    fogDensity: 0.0062,
    sunColor: new Color(0xedf2f8),
    sunIntensity: 1.55,
    ambientSky: new Color(0xa6b8c8),
    ambientGround: new Color(0x495663),
    ambientIntensity: 1.05,
    starOpacity: 0,
  },
  {
    // Punching straight through the sunlit cloud deck top!
    time: 16.0,
    zenith: new Color(0x5094d4),
    mid: new Color(0xa5cae9),
    horizon: new Color(0xe4eff8),
    fog: new Color(0xc7ddf0),
    fogDensity: 0.0038,
    sunColor: new Color(0xfffaf0),
    sunIntensity: 1.95,
    ambientSky: new Color(0xcce0f5),
    ambientGround: new Color(0x88a2bd),
    ambientIntensity: 1.15,
    starOpacity: 0,
  },
  {
    // Sunlit azure stratosphere above blazing white cloud sea.
    time: 20.5,
    zenith: new Color(0x1358ab),
    mid: new Color(0x3b84cf),
    horizon: new Color(0xaed4f5),
    fog: new Color(0x4889cb),
    fogDensity: 0.0022,
    sunColor: new Color(0xfff7e8),
    sunIntensity: 2.35,
    ambientSky: new Color(0x6ca9e8),
    ambientGround: new Color(0x8aa8c4),
    ambientIntensity: 1.05,
    starOpacity: 0.02,
  },
  {
    // Upper stratosphere: rich cobalt -> deep indigo.
    time: 28.0,
    zenith: new Color(0x091f56),
    mid: new Color(0x16428f),
    horizon: new Color(0x5293d4),
    fog: new Color(0x12326e),
    fogDensity: 0.0011,
    sunColor: new Color(0xfff8ed),
    sunIntensity: 2.45,
    ambientSky: new Color(0x2a569e),
    ambientGround: new Color(0x2d4e78),
    ambientIntensity: 0.85,
    starOpacity: 0.25,
  },
  {
    // Mesosphere / Kármán Line: velvety indigo -> black, stars emerging.
    time: 34.5,
    zenith: new Color(0x04091d),
    mid: new Color(0x0a1a47),
    horizon: new Color(0x26599e),
    fog: new Color(0x07122e),
    fogDensity: 0.00045,
    sunColor: new Color(0xfffaf2),
    sunIntensity: 2.6,
    ambientSky: new Color(0x182b52),
    ambientGround: new Color(0x1b3b66),
    ambientIntensity: 0.68,
    starOpacity: 0.72,
  },
  {
    // Low orbit: black space, crisp stars above, bright planetary limb below.
    time: 40.0,
    zenith: new Color(0x02040a),
    mid: new Color(0x040814),
    horizon: new Color(0x0d2142),
    fog: new Color(0x03060f),
    fogDensity: 0.00018,
    sunColor: new Color(0xffffff),
    sunIntensity: 2.75,
    ambientSky: new Color(0x121928),
    ambientGround: new Color(0x1d406b),
    ambientIntensity: 0.62,
    starOpacity: 1.0,
  },
  {
    time: 60.0,
    zenith: new Color(0x010307),
    mid: new Color(0x03060e),
    horizon: new Color(0x08152c),
    fog: new Color(0x020409),
    fogDensity: 0.00012,
    sunColor: new Color(0xffffff),
    sunIntensity: 2.75,
    ambientSky: new Color(0x121928),
    ambientGround: new Color(0x1a3860),
    ambientIntensity: 0.62,
    starOpacity: 1.0,
  },
];
