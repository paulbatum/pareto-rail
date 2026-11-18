import { Color, Euler, MathUtils, Matrix4, Quaternion, Vector3 } from 'three';
import type { Rng } from '../../../engine/rng';
import { flightPoint } from '../flight';
import {
  BELLY_TURRET_SITES,
  CORE_SITES,
  coreWorldPosition,
  GENERATOR_SITES,
  generatorWorldPosition,
  HULL_TURRET_SITES,
  turretWorldPosition,
} from '../gameplay';
import {
  aheadBetween,
  type BuildFrame,
  type CARRIER,
  type DREADNOUGHT,
  type FLANK,
  type HOME,
  type LineShip,
} from './battlefield';
import { buildEnemyCruiser, buildFriendlyCruiser, GlowBuilder, HullBuilder, type Rect } from './ships';

// Hero-ship construction: the four hulls the rail actually touches, plus the
// line ships in the distance. Each builder works in its ship's build frame
// (x right of the pass, y up, z = −ahead) and returns world-space geometry.
// Dimensions arrive from battlefield.ts; colours arrive from the spine.

export type FleetColors = {
  homeHull: Color;
  homeShade: Color;
  homeGlow: Color;
  enemyHull: Color;
  enemyShade: Color;
  enemyGlow: Color;
};

const sideRect = (side: number, inner: number, outer: number, yMin: number, yMax: number): Rect =>
  side > 0 ? [inner, outer, yMin, yMax] : [-outer, -inner, yMin, yMax];

function frameLocal(frame: BuildFrame, world: Vector3) {
  const d = world.clone().sub(frame.origin);
  return { x: d.dot(frame.right), y: d.dot(frame.up), ahead: d.dot(frame.forward) };
}

function addEngineFlames(glow: GlowBuilder, frame: BuildFrame, nozzles: Array<{ x: number; y: number; ahead: number; radius: number }>, color: Color, aftSign: number) {
  const aft = frame.forward.clone().multiplyScalar(aftSign);
  for (const nozzle of nozzles) {
    const base = frame.point(nozzle.x, nozzle.y, nozzle.ahead);
    glow.flame(base, aft, nozzle.radius * 3.4, nozzle.radius * 0.42, color, 1.1);
    glow.disc(base.clone().addScaledVector(aft, 0.4), aft, nozzle.radius * 1.6, color, 0.7);
  }
}

// ---- home flagship: the launch deck ---------------------------------------------------

export function buildHomeFlagship(home: typeof HOME, colors: FleetColors, glow: GlowBuilder, rng: Rng) {
  const b = new HullBuilder(colors.homeHull);
  const shade = colors.homeShade;
  const T = home.trenchHalfWidth;
  const floor = home.floorY;
  const rim = home.rimY;
  const bow = -home.bowAhead;
  const bay = home.bayBehind;

  // Launch trench: floor, the two fore-hulls either side of it, and the prow under its mouth.
  b.loft(bow, bay, [-T - 3, T + 3, floor - 13, floor], [-T - 3, T + 3, floor - 27, floor]);
  for (const side of [-1, 1]) {
    b.loft(bow, bay, sideRect(side, T, 13, -15, rim), sideRect(side, T, 41, -30, rim));
    b.loft(bow - 16, bow, sideRect(side, T + 2, T + 3, -4, rim - 2.4), sideRect(side, T, 13, -15, rim), { tint: shade });
  }
  b.loft(bow - 24, bow, [-1.5, 1.5, -9, -5], [-T - 3, T + 3, floor - 13, floor], { tint: shade });

  // Wall ribs and lamps every 8 units: the launch's speed is read off these.
  for (let z = bow + 4; z < bay - 2; z += 8) {
    for (const side of [-1, 1]) {
      b.box(side * (T - 0.25), (rim + floor) / 2, z, 0.5, rim - floor, 0.8, { tint: shade });
      b.box(side * (T - 0.58), 2.1, z, 0.22, 0.55, 1.1, { glow: 1 });
      b.box(side * (T - 0.58), -1.5, z + 4, 0.2, 0.3, 2.2, { glow: 0.5 });
    }
  }
  // Catapult rails with lamp studs, and a centreline guide.
  for (const side of [-1, 1]) {
    b.box(side * 2.3, floor + 0.14, (bow + bay) / 2, 0.4, 0.28, bay - bow, { tint: shade });
    for (let z = bow + 2; z < bay; z += 4) b.box(side * 2.3, floor + 0.32, z, 0.6, 0.1, 0.6, { glow: 0.9 });
  }
  b.box(0, floor + 0.04, (bow + bay) / 2, 0.6, 0.08, bay - bow, { glow: 0.28 });
  // Gantry hoops overhead.
  for (const z of [-9, -25, -41, -57]) {
    b.box(0, rim + 1.5, z, T * 2 + 7, 1.1, 1.5, { tint: shade });
    for (const side of [-1, 1]) {
      b.box(side * (T + 2.4), rim + 0.5, z, 1.4, 1.4, 1.5, { tint: shade });
      b.box(side * 4.2, rim + 0.9, z, 1.6, 0.14, 0.6, { glow: 1 });
    }
  }
  // The bay behind the catapult: a lit door in a tall face.
  b.box(0, 8, bay + 3, T * 2 + 12, 24, 6);
  b.box(0, 0.3, bay - 0.08, T * 2 - 2.4, 5.2, 0.3, { glow: 0.5 });

  // Everything aft of the bay.
  const stern = bay + 266;
  b.loft(bay, stern - 40, [-41, 41, -30, rim], [-37, 37, -27, rim]);
  b.loft(stern - 40, stern, [-37, 37, -27, rim], [-28, 28, -20, rim - 3]);
  b.loft(-30, stern - 30, [-5, 5, -40, -26], [-9, 9, -44, -24], { tint: shade });
  b.loft(bay + 6, bay + 176, [-27, 27, rim, rim + 12], [-22, 22, rim, rim + 10]);
  b.loft(bay + 34, bay + 126, [-15, 15, rim + 11, rim + 24], [-13, 13, rim + 10, rim + 21], { tint: shade });
  b.box(0, rim + 34, bay + 76, 12, 22, 22);
  b.box(0, rim + 41, bay + 76, 36, 2.2, 8, { tint: shade });
  b.box(0, rim + 52, bay + 80, 1.2, 16, 1.2, { tint: shade });
  for (const side of [-1, 1]) {
    b.loft(bay + 12, bay + 232, sideRect(side, 40, 48, -13, -2), sideRect(side, 36, 44, -11, -2), { tint: shade });
    for (let i = 0; i < 7; i += 1) b.box(side * 51, -7, bay + 30 + i * 30, 9, 1.6, 2.4);
    b.box(side * 48.2, -11.5, bay + 122, 0.3, 0.7, 200, { glow: 0.5 });
  }
  for (let i = 0; i < 26; i += 1) {
    const z = bay + 180 + rng() * 76;
    b.box((rng() - 0.5) * 60, rim + 0.3 + rng() * 0.8, z, 2 + rng() * 7, 0.8 + rng() * 3, 2 + rng() * 9, { tint: rng() < 0.5 ? shade : undefined });
  }
  for (let i = 0; i < 14; i += 1) {
    const side = i % 2 === 0 ? -1 : 1;
    const z = bow + 6 + rng() * (bay - bow - 12);
    const t = (z - bow) / (bay - bow);
    const outer = MathUtils.lerp(13, 41, t);
    b.box(side * (T + 2 + rng() * Math.max(1, outer - T - 5)), rim + 0.25 + rng() * 0.5, z, 1.5 + rng() * 3, 0.5 + rng() * 1.4, 1.5 + rng() * 5, { tint: shade });
  }
  const nozzles = [-21, -7, 7, 21].map((x) => ({ x, y: -9, ahead: -(stern + 4), radius: 6 }));
  for (const nozzle of nozzles) {
    b.prism(nozzle.x, nozzle.y, stern + 1, 6, 7.2, 8, 10, 'z', { tint: shade });
    b.prism(nozzle.x, nozzle.y, stern + 4.6, 5.2, 5.2, 0.8, 10, 'z', { glow: 1 });
  }
  addEngineFlames(glow, home.frame, nozzles, colors.homeGlow, -1);
  return b.build(home.frame.matrix);
}

// ---- the flank cruiser: wall, gun shelf, ledge ----------------------------------------------

export type FlankBuild = {
  geometry: ReturnType<HullBuilder['build']>;
  /** World-space muzzle positions, one per battery, with the direction the battery fires. */
  muzzles: Vector3[];
  fireDirection: Vector3;
};

export function buildFlankCruiser(flank: typeof FLANK, flankStartTime: number, colors: FleetColors, glow: GlowBuilder, rng: Rng): FlankBuild {
  const b = new HullBuilder(colors.homeHull);
  const shade = colors.homeShade;
  const W = flank.wallX;
  const port = W - flank.beam;
  const zStern = flank.sternBehind;
  const zTaper = -(flank.runLength - 8);
  const zBow = -(flank.runLength + flank.bowBeyond);
  const shelf = flank.shelfY;
  const ledge = flank.ledgeY;

  // Core hull, set back behind the armour belt the run follows.
  b.loft(zTaper, zStern, [port, W - 3, -40, 34], [port + 5, W - 3, -36, 30]);
  b.loft(zTaper, zStern - 5, [W - 3.2, W, ledge, shelf], [W - 3.2, W, ledge, shelf]);
  b.loft(zBow, zTaper, [W - 34, W - 30, -7, 8], [port, W - 3, -40, 34]);
  b.loft(zBow, zTaper, [W - 32.5, W - 31.5, -2, 3], [W - 3.2, W, ledge, shelf], { tint: shade });
  // The gun shelf overhead and the ledge below: a C-shaped channel open to starboard.
  b.loft(zTaper + 14, zStern - 16, [W - 1, -7, shelf, shelf + 8], [W - 1, -7, shelf, shelf + 8], { tint: shade });
  b.loft(zTaper - 22, zTaper + 14, [W - 6, W - 4, shelf + 1, shelf + 4], [W - 1, -7, shelf, shelf + 8], { tint: shade });
  b.loft(zTaper + 8, zStern - 10, [W - 1, -11, ledge - 8, ledge], [W - 1, -11, ledge - 8, ledge], { tint: shade });
  b.loft(zTaper - 20, zTaper + 8, [W - 6, W - 4, ledge - 4, ledge - 1], [W - 1, -11, ledge - 8, ledge], { tint: shade });
  b.box(-7.05, shelf + 0.5, (zTaper + zStern) / 2, 0.2, 0.5, zStern - zTaper - 40, { glow: 0.6 });
  b.box(-11.05, ledge - 0.5, (zTaper + zStern) / 2, 0.2, 0.4, zStern - zTaper - 30, { glow: 0.45 });
  // A lit gallery let into the belt.
  b.box(W + 0.06, -2.2, (zTaper + zStern) / 2 - 10, 0.14, 1.0, (zStern - zTaper) * 0.78, { glow: 0.22 });

  // Upperworks and the far side — only ever seen as silhouette.
  b.loft(zTaper + 40, zStern - 30, [port + 12, W - 10, 34, 46], [port + 14, W - 12, 30, 42], { tint: shade });
  b.box((port + W) / 2, 54, zStern - 90, 18, 20, 30);
  b.box((port + W) / 2, 60, zStern - 90, 40, 2.4, 9, { tint: shade });
  b.box((port + W) / 2, 72, zStern - 86, 1.4, 20, 1.4, { tint: shade });
  b.loft(zTaper + 20, zStern - 20, [port - 8, port, -12, 6], [port - 8, port, -12, 6], { tint: shade });
  b.loft(zTaper, zStern - 40, [(port + W) / 2 - 5, (port + W) / 2 + 5, -54, -40], [(port + W) / 2 - 8, (port + W) / 2 + 8, -50, -36], { tint: shade });

  // Pilasters with lamps: one passes the canopy on every beat of the run.
  for (const time of flank.ribTimes) {
    const z = -aheadBetween(flankStartTime, time);
    if (z > zStern - 8 || z < zTaper + 4) continue;
    b.box(W + 0.36, (shelf + ledge) / 2, z, 0.72, shelf - ledge, 1.2, { tint: shade });
    b.box(W + 0.8, shelf - 2.6, z, 0.2, 0.9, 0.7, { glow: 1 });
    b.box(W + 0.8, ledge + 2.2, z, 0.2, 0.7, 0.7, { glow: 0.7 });
    b.box(-9, shelf - 0.06, z, 3.2, 0.12, 0.5, { glow: 0.6 });
  }

  // Broadside batteries: casemates under the shelf, twin barrels run out over the pass.
  const muzzles: Vector3[] = [];
  for (const time of flank.batteryTimes) {
    const ahead = aheadBetween(flankStartTime, time) + 2;
    const z = -ahead;
    b.box(-10.5, shelf + 2.2, z, 7.4, 4.4, 6.4, { tint: shade });
    b.box(-6.4, shelf + 2.2, z, 1.2, 3.2, 4.6);
    for (const offset of [-1.25, 1.25]) {
      b.prism(-1.2, shelf + 2.3, z + offset, 0.7, 0.55, 10.5, 8, 'x');
      b.prism(3.9, shelf + 2.3, z + offset, 0.85, 0.85, 1.0, 8, 'x', { tint: shade });
      b.prism(4.45, shelf + 2.3, z + offset, 0.5, 0.5, 0.12, 8, 'x', { glow: 0.8 });
    }
    muzzles.push(flank.frame.point(4.6, shelf + 2.3, ahead));
  }

  for (let i = 0; i < 40; i += 1) {
    const z = zTaper + 30 + rng() * (zStern - zTaper - 60);
    b.box(W - 6 - rng() * (flank.beam - 16), 34 + rng() * 0.6, z, 2 + rng() * 6, 0.8 + rng() * 3, 2 + rng() * 9, { tint: rng() < 0.5 ? shade : undefined });
  }

  const nozzles = [W - 10, W - 25, W - 40, W - 55].map((x) => ({ x, y: -3, ahead: -(zStern + 5), radius: 5 }));
  for (const nozzle of nozzles) {
    b.prism(nozzle.x, nozzle.y, zStern + 2, 5, 6, 8, 10, 'z', { tint: shade });
    b.prism(nozzle.x, nozzle.y, zStern + 5.6, 4.3, 4.3, 0.8, 10, 'z', { glow: 1 });
  }
  addEngineFlames(glow, flank.frame, nozzles, colors.homeGlow, -1);
  return { geometry: b.build(flank.frame.matrix), muzzles, fireDirection: flank.frame.right.clone() };
}

// ---- the carrier: a ceiling to fly under --------------------------------------------------------

export function buildCarrier(carrier: typeof CARRIER, bellyMidTime: number, colors: FleetColors, glow: GlowBuilder, rng: Rng) {
  const b = new HullBuilder(colors.enemyHull);
  const shade = colors.enemyShade;
  const C = carrier.ceilingY;
  const K = carrier.keelX;
  const kb = carrier.keelBottomY;
  const zProw = carrier.prowBehind;
  const zStern = -carrier.sternAhead;

  // Belly plate, the two keels that wall the channel, and the mass above.
  b.loft(zStern, zProw, [-K, K, C, C + 9], [-K, K, C, C + 9]);
  for (const side of [-1, 1]) {
    b.loft(zStern, zProw, sideRect(side, K, K + 6, kb, C + 9), sideRect(side, K, K + 5, kb + 5, C + 9));
    b.loft(zProw, zProw + 26, sideRect(side, K, K + 5, kb + 5, C + 9), sideRect(side, K + 2, K + 3, C, C + 6), { tint: shade });
    b.box(side * (K - 0.12), kb + 0.7, (zStern + zProw) / 2, 0.24, 0.5, zProw - zStern - 6, { glow: 0.7 });
    b.box(side * (K - 0.12), C - 2.6, (zStern + zProw) / 2, 0.2, 0.3, zProw - zStern - 6, { glow: 0.35 });
    // Forked prow reaching back up the rail.
    b.loft(zProw, zProw + 28, sideRect(side, 5, 30, C - 2, C + 32), sideRect(side, 14, 17, C + 9, C + 15));
  }
  b.loft(zStern, zProw, [-37, 37, C + 9, C + 46], [-31, 31, C + 9, C + 38]);
  b.loft(zStern - 26, zStern, [-27, 27, C + 12, C + 36], [-37, 37, C + 9, C + 46], { tint: shade });
  b.box(0, C + 24, zStern - 26.4, 40, 9, 0.5, { glow: 1 });
  for (let i = 0; i < 6; i += 1) {
    const z = zStern + 12 + i * ((zProw - zStern - 20) / 5);
    const tall = 16 + Math.sin((i / 5) * Math.PI) * 18 + rng() * 6;
    b.wedge(0, C + 44, z, 2.2, tall, 9, { front: [1, 1], back: [1, 0.12], anchor: 'bottom' }, { tint: shade });
  }

  // Ceiling ribs on the beat, with lamp studs at the keels.
  for (const time of carrier.ribTimes) {
    const z = -aheadBetween(bellyMidTime, time);
    if (z < zStern + 1 || z > zProw - 1) continue;
    b.box(0, C - 0.4, z, K * 2, 0.8, 1.0, { tint: shade });
    for (const side of [-1, 1]) b.box(side * (K - 0.7), C - 1.3, z, 0.34, 0.5, 0.6, { glow: 1 });
  }
  // Hangar bays: lit slots the fighters fall out of.
  for (const ahead of carrier.bayAheads) {
    const z = -ahead;
    b.box(0, C - 0.07, z, 14, 0.14, 6, { glow: 0.5 });
    b.box(0, C - 0.5, z - 3.4, 15.6, 1.0, 0.8, { tint: shade });
    b.box(0, C - 0.5, z + 3.4, 15.6, 1.0, 0.8, { tint: shade });
  }
  // Mounts for the ventral turrets: pylons from the plate, arms from the keels.
  for (const site of BELLY_TURRET_SITES) {
    const local = frameLocal(carrier.frame, turretWorldPosition(site));
    const z = -local.ahead + 0.9;
    if (site.mount === 'ceiling') {
      const top = local.y + 1.0;
      b.prism(local.x, (top + C) / 2, z, 0.75, 0.5, C - top, 6, 'y', { tint: shade });
      b.box(local.x, C - 0.4, z, 2.6, 0.8, 2.6, { tint: shade });
    } else {
      const side = Math.sign(local.x);
      const inner = Math.abs(local.x) + 1.0;
      b.box(side * (inner + K) / 2, local.y, z, K - inner, 0.8, 1.1, { tint: shade });
      b.box(side * inner, local.y, z, 0.7, 1.9, 1.7, { tint: shade });
    }
  }
  const nozzles = [-12, 0, 12].map((x) => ({ x, y: C + 24, ahead: -(zStern - 27), radius: 4.2 }));
  addEngineFlames(glow, carrier.frame, nozzles, colors.enemyGlow, 1);
  return b.build(carrier.frame.matrix);
}

// ---- the dreadnought: deck, trench, core chamber, in three pieces ------------------------------------

export type DreadnoughtBuild = {
  /** bow, midships, stern — split at DREADNOUGHT.breakAheads so the hull can come apart. */
  chunks: Array<ReturnType<HullBuilder['build']>>;
  chunkCenters: Vector3[];
};

export function buildDreadnought(dread: typeof DREADNOUGHT, hullPassStart: number, colors: FleetColors, glow: GlowBuilder, rng: Rng): DreadnoughtBuild {
  const shade = colors.enemyShade;
  const builders = [new HullBuilder(colors.enemyHull), new HullBuilder(colors.enemyHull), new HullBuilder(colors.enemyHull)];
  const [breakA, breakB] = dread.breakAheads;
  const chunkFor = (ahead: number) => builders[ahead < breakA ? 0 : ahead < breakB ? 1 : 2];

  const bow = dread.bowAhead;
  const stern = dread.sternAhead;
  const core = dread.coreAhead;
  const chamberEnd = core + dread.chamberLength;
  const depth = dread.trenchDepth;
  const B = dread.halfBeam;

  const halfBeam = (a: number) => {
    if (a <= -10) return MathUtils.lerp(4, 50, MathUtils.clamp((a - bow) / (-10 - bow), 0, 1));
    if (a <= 40) return MathUtils.lerp(50, B, (a + 10) / 50);
    if (a <= stern - 40) return B;
    return MathUtils.lerp(B, B - 10, (a - (stern - 40)) / 40);
  };
  const keel = (a: number) => MathUtils.lerp(10, 44, MathUtils.clamp((a - bow) / (-10 - bow), 0, 1));
  const trench = (a: number) => {
    if (a < core) return 0;
    if (a <= chamberEnd) return dread.chamberHalfWidth;
    if (a <= chamberEnd + 8) return MathUtils.lerp(dread.chamberHalfWidth, dread.trenchHalfWidth, (a - chamberEnd) / 8);
    return dread.trenchHalfWidth;
  };

  // Hull sections between stations; the trench (and the wider core chamber)
  // is simply the gap left between the port and starboard halves.
  const stations = [bow, -44, -10, 40, breakA, core, chamberEnd, chamberEnd + 8, breakB, stern - 40, stern].sort((x, y) => x - y);
  for (let i = 0; i < stations.length - 1; i += 1) {
    const a0 = stations[i];
    const a1 = stations[i + 1];
    const b = chunkFor((a0 + a1) / 2);
    const w0 = halfBeam(a0);
    const w1 = halfBeam(a1);
    const k0 = keel(a0);
    const k1 = keel(a1);
    // z = −ahead, so the aft station is the loft's front.
    const tw0 = a0 >= core ? trench(a0) : 0;
    const tw1 = a0 >= core ? trench(a1) : 0;
    if (a0 >= core) {
      for (const side of [-1, 1]) b.loft(-a1, -a0, sideRect(side, tw1, w1, -k1, 0), sideRect(side, tw0, w0, -k0, 0));
      b.loft(-a1, -a0, [-tw1, tw1, -k1, -depth], [-tw0, tw0, -k0, -depth], { tint: shade });
    } else {
      b.loft(-a1, -a0, [-w1, w1, -k1, 0], [-w0, w0, -k0, 0]);
    }
    if (a0 >= -10) {
      for (const side of [-1, 1]) {
        b.loft(-a1, -a0, sideRect(side, w1, w1 + 7, -17, -3), sideRect(side, w0, w0 + 7, -17, -3), { tint: shade });
        b.box(side * ((w0 + w1) / 2 + 7.1), -10, -(a0 + a1) / 2, 0.24, 0.6, (a1 - a0) * 0.9, { glow: 0.5 });
      }
    }
  }
  // Ventral fin and the forked prow.
  chunkFor(120).loft(-(breakB), -(breakA), [-5, 5, -74, -44], [-4, 4, -66, -44], { tint: shade });
  chunkFor(180).loft(-(stern - 20), -breakB, [-4, 4, -60, -40], [-5, 5, -74, -44], { tint: shade });
  for (const side of [-1, 1]) {
    builders[0].loft(40, 124, sideRect(side, 30, 46, -14, 0), sideRect(side, 30, 32, -6, -3));
  }

  // Upperworks: the command tower to starboard of the trench, a lesser one to port, stern spines.
  const mid = builders[1];
  mid.loft(-138, -76, [22, 50, 0, 18], [24, 48, 0, 16]);
  mid.loft(-128, -86, [26, 46, 16, 36], [28, 44, 16, 33], { tint: shade });
  mid.box(36, 44, -106, 12, 18, 22);
  mid.box(36, 46, -106, 42, 2.4, 9, { tint: shade });
  mid.wedge(36, 53, -106, 2, 26, 8, { front: [1, 1], back: [1, 0.1], anchor: 'bottom' }, { tint: shade });
  mid.box(30, 30, -85.6, 6, 2.2, 0.4, { glow: 0.9 });
  const aft = builders[2];
  aft.loft(-176, -152, [-52, -38, 0, 24], [-50, -40, 0, 20]);
  aft.wedge(-45, 24, -164, 2, 18, 10, { front: [1, 1], back: [1, 0.1], anchor: 'bottom' }, { tint: shade });
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i += 1) {
      aft.wedge(side * 31, 0, -(stern - 46 + i * 15), 2.4, 20 + i * 7, 11, { front: [1, 1], back: [1, 0.12], anchor: 'bottom' }, { tint: shade });
    }
    // Engine banks either side of the trench mouth.
    aft.loft(-(stern + 20), -stern, sideRect(side, 14, 42, -34, -8), sideRect(side, 12, 46, -38, -4), { tint: shade });
    aft.box(side * 28, -21, -(stern + 20.3), 24, 12, 0.5, { glow: 1 });
  }
  const nozzles = [-28, 28].flatMap((x) => [-9, 9].map((dx) => ({ x: x + dx, y: -21, ahead: stern + 21, radius: 5 })));
  addEngineFlames(glow, dread.frame, nozzles, colors.enemyGlow, 1);

  // --- deck dressing along the first pass (kept low: the turrets stand on it) ---
  const passX = dread.passX;
  for (const time of dread.deckRibTimes) {
    const a = aheadBetween(hullPassStart, time);
    if (a < -6 || a > stern - 46) continue;
    const inner = -trench(a) - 0.8;
    const outer = -Math.min(halfBeam(a) - 1, 53);
    chunkFor(a).box((inner + outer) / 2, 0.24, -a, inner - outer, 0.48, 0.9, { tint: shade });
    chunkFor(a).box(passX - 8.5, 0.5, -a, 0.9, 0.2, 0.5, { glow: 1 });
    chunkFor(a).box(passX + 8.5, 0.5, -a, 0.9, 0.2, 0.5, { glow: 1 });
  }
  for (const [x, glowAmount] of [[passX - 16, 0.5], [passX + 4, 0.35]] as const) {
    for (const [from, to] of [[0, breakA], [breakA, breakB], [breakB, stern - 50]] as const) {
      chunkFor((from + to) / 2).box(x, 0.1, -(from + to) / 2, 0.3, 0.2, to - from - 1, { glow: glowAmount });
    }
  }
  for (let i = 0; i < 70; i += 1) {
    const a = rng() * (stern - 50);
    const x = -B + 6 + rng() * (B - 6 - trench(a) - 3);
    chunkFor(a).box(x, 0.2 + rng() * 0.6, -a, 2 + rng() * 6, 0.5 + rng() * 1.1, 2 + rng() * 7, { rz: (rng() - 0.5) * 0.1, tint: rng() < 0.6 ? shade : undefined });
  }
  for (let i = 0; i < 46; i += 1) {
    const a = -20 + rng() * (stern - 30);
    const x = trench(a) + 4 + rng() * (halfBeam(a) - trench(a) - 8);
    if (a > 70 && a < 142 && x > 18 && x < 54) continue;
    chunkFor(a).box(x, 0.4 + rng() * 1.6, -a, 2 + rng() * 8, 0.8 + rng() * 3.4, 2 + rng() * 9, { tint: rng() < 0.6 ? shade : undefined });
  }

  // Mounts: generator pylons, turret plinths and masts.
  for (const site of GENERATOR_SITES) {
    const local = frameLocal(dread.frame, generatorWorldPosition(site));
    const b = chunkFor(local.ahead);
    const top = local.y - 1.7;
    b.prism(local.x, top / 2, -local.ahead, 1.9, 1.0, top, 8, 'y', { tint: shade });
    b.box(local.x, 0.5, -local.ahead, 6, 1.0, 6);
    for (const angle of [0, Math.PI / 2]) b.box(local.x, 1.6, -local.ahead, 7.4, 2.2, 0.5, { ry: angle + Math.PI / 4, tint: shade });
    b.prism(local.x, top + 0.2, -local.ahead, 1.5, 1.5, 0.4, 8, 'y', { glow: 0.8 });
  }
  for (const site of HULL_TURRET_SITES) {
    const local = frameLocal(dread.frame, turretWorldPosition(site));
    const b = chunkFor(local.ahead);
    const top = local.y - 1.0;
    if (site.mount === 'mast') {
      b.prism(local.x, top / 2, -local.ahead, 0.9, 0.42, top, 6, 'y', { tint: shade });
      b.box(local.x, 0.4, -local.ahead, 3.4, 0.8, 3.4);
      b.box(local.x, top * 0.55, -local.ahead, 3.6, 0.3, 0.3, { tint: shade });
    } else {
      b.box(local.x, top / 2, -local.ahead, 2.6, top, 2.6, { tint: shade });
      b.box(local.x, 0.3, -local.ahead, 4.2, 0.6, 4.2);
    }
  }

  // --- the trench ---
  const pathDepth = dread.trenchPathDepth;
  const tw = dread.trenchHalfWidth;
  let ribIndex = 0;
  for (const time of dread.trenchRibTimes) {
    const a = dread.frame.origin.z - flightPoint(time).z;
    ribIndex += 1;
    if (a > stern - 3 || a < chamberEnd + 10) continue;
    const b = chunkFor(a);
    for (const side of [-1, 1]) {
      b.box(side * (tw - 0.35), -depth / 2, -a, 0.7, depth, 1.1, { tint: shade });
      b.box(side * (tw - 0.76), -pathDepth + 1.4, -a, 0.16, 2.6, 0.5, { glow: 1 });
    }
    b.box(0, -depth + 0.2, -a, tw * 2, 0.4, 0.9, { tint: shade });
    if (ribIndex % 2 === 0 && a > chamberEnd + 46) b.box(0, -0.8, -a, tw * 2, 1.3, 1.7, { tint: shade });
  }
  for (const [from, to] of [[chamberEnd + 9, breakB], [breakB, stern - 1]] as const) {
    const b = chunkFor((from + to) / 2);
    for (const side of [-1, 1]) {
      b.box(side * (tw - 0.13), -pathDepth + 3.6, -(from + to) / 2, 0.22, 0.3, to - from, { glow: 0.6 });
      b.box(side * (tw - 0.13), -pathDepth - 3.4, -(from + to) / 2, 0.22, 0.3, to - from, { glow: 0.45 });
      b.box(side * (tw - 0.6), -pathDepth - 1.0, -(from + to) / 2, 0.9, 0.9, to - from, { tint: shade });
    }
    b.box(0, -depth + 0.08, -(from + to) / 2, 0.5, 0.12, to - from, { glow: 0.3 });
  }

  // --- the core chamber: three housings on the reactor bulkhead ---
  const cw = dread.chamberHalfWidth;
  mid.box(0, -depth / 2, -(core - 0.2), cw * 2, depth, 0.6, { tint: shade });
  mid.box(11, 2.4, -(core - 6), 20, 4.8, 10);
  mid.box(11, 5.0, -(core - 6), 16, 0.4, 6, { glow: 0.5 });
  for (const side of [-1, 1]) {
    mid.box(side * (cw - 0.1), -pathDepth, -(core + dread.chamberLength / 2), 0.2, 0.4, dread.chamberLength - 2, { glow: 0.8 });
    mid.box(side * (cw - 0.1), -pathDepth + 5, -(core + dread.chamberLength / 2), 0.2, 0.3, dread.chamberLength - 2, { glow: 0.5 });
    mid.box(side * cw, 0.3, -(core + dread.chamberLength / 2), 1.2, 0.6, dread.chamberLength, { tint: shade });
  }
  for (const site of CORE_SITES) {
    const local = frameLocal(dread.frame, coreWorldPosition(site));
    mid.prism(local.x, local.y, -(core + 0.5), 3.3, 3.0, 1.0, 6, 'z', { tint: shade });
    mid.box(local.x, local.y - 4.4, -(core + 0.25), 0.7, 5.2, 0.5, { glow: 0.7 });
    mid.box(local.x, local.y, -(core + 0.2), 9.5, 0.5, 0.4, { glow: 0.45 });
  }

  const chunkCenters = [
    dread.frame.point(0, -14, (bow + breakA) / 2),
    dread.frame.point(0, -14, (breakA + breakB) / 2),
    dread.frame.point(0, -14, (breakB + stern) / 2),
  ];
  return { chunks: builders.map((builder) => builder.build(dread.frame.matrix)), chunkCenters };
}

// ---- line ships ---------------------------------------------------------------------------------

const scratchQuaternion = new Quaternion();
const scratchScale = new Vector3(1, 1, 1);

export function shipMatrix(position: Vector3, yawDegrees: number, rollDegrees = 0) {
  scratchQuaternion.setFromEuler(new Euler(0, -MathUtils.degToRad(yawDegrees), MathUtils.degToRad(rollDegrees), 'YXZ'));
  return new Matrix4().compose(position, scratchQuaternion, scratchScale);
}

/** One merged geometry per side for every ship in the list, plus their engine glows. */
export function buildLineShips(ships: readonly LineShip[], side: LineShip['side'], colors: FleetColors, glow: GlowBuilder, rng: Rng) {
  const geometries: Array<ReturnType<HullBuilder['build']>> = [];
  for (const ship of ships) {
    if (ship.side !== side) continue;
    const matrix = shipMatrix(new Vector3(...ship.position), ship.yawDegrees, ship.rollDegrees);
    const aft = new Vector3(0, 0, 1).transformDirection(matrix);
    if (side === 'home') {
      const builder = new HullBuilder(colors.homeHull);
      const { nozzles, nozzleRadius } = buildFriendlyCruiser(builder, ship, rng, colors.homeShade);
      for (const nozzle of nozzles) {
        const base = nozzle.clone().applyMatrix4(matrix);
        glow.flame(base, aft, nozzleRadius * 3.4, nozzleRadius * 0.42, colors.homeGlow, 1.1);
        glow.disc(base.clone().addScaledVector(aft, 0.4), aft, nozzleRadius * 1.6, colors.homeGlow, 0.7);
      }
      geometries.push(builder.build(matrix));
    } else {
      const builder = new HullBuilder(colors.enemyHull);
      const { slit, slitHalfWidth, slitHalfHeight } = buildEnemyCruiser(builder, ship, rng, colors.enemyShade);
      const right = new Vector3(1, 0, 0).transformDirection(matrix);
      for (const offset of [-0.6, 0, 0.6]) {
        const base = slit.clone().applyMatrix4(matrix).addScaledVector(right, offset * slitHalfWidth);
        glow.flame(base, aft, slitHalfHeight * 6, slitHalfHeight * 0.7, colors.enemyGlow, 1.0);
        glow.disc(base.clone().addScaledVector(aft, 0.4), aft, slitHalfHeight * 2.6, colors.enemyGlow, 0.6);
      }
      geometries.push(builder.build(matrix));
    }
  }
  return geometries;
}

/** A dead enemy hull in two pieces, for the eye of the battle. */
export function buildWreck(position: Vector3, yawDegrees: number, rollDegrees: number, colors: FleetColors, rng: Rng) {
  const builder = new HullBuilder(colors.enemyHull);
  const shade = colors.enemyShade;
  // Fore half: the forked prow, sheared off.
  for (const side of [-1, 1]) {
    builder.wedge(side * 9, 0, -30, 9, 9, 44, { front: [0.08, 0.2], back: [1, 1] }, { rz: side * 0.14 });
  }
  builder.wedge(0, 0, -2, 24, 15, 16, { front: [0.8, 0.8], back: [0.9, 1] });
  // Aft half: adrift, rolled over, trailing plates.
  builder.wedge(8, -9, 36, 26, 15, 40, { front: [1, 1], back: [0.6, 0.7] }, { rx: 0.5, rz: 0.9, ry: 0.35 });
  builder.wedge(8, -4, 40, 1.4, 16, 9, { front: [1, 0.1], back: [1, 1], anchor: 'bottom' }, { rx: 0.5, rz: 0.9, ry: 0.35, tint: shade });
  for (let i = 0; i < 18; i += 1) {
    builder.box((rng() - 0.5) * 34, (rng() - 0.5) * 22 - 4, 8 + rng() * 14, 0.6 + rng() * 3.4, 0.3 + rng() * 1.2, 0.8 + rng() * 4, {
      rx: rng() * 3,
      ry: rng() * 3,
      rz: rng() * 3,
      tint: rng() < 0.5 ? shade : undefined,
    });
  }
  return builder.build(shipMatrix(position, yawDegrees, rollDegrees));
}
