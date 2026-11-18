import { Matrix4, Vector3 } from 'three';
import { flightDistanceAt, flightFrame, flightPoint } from '../flight';
import { BELLY_CEILING_Y, BELLY_KEEL_X, CORE_STANDOFF, FLANK_SHELF_Y, FLANK_WALL_X, HULL_DECK_Y } from '../gameplay';
import { bar, BROADSIDE_BEAT, FINALE_TIME, FLANK_TIME } from '../timing';

// Battlefield layout: where every named ship sits, derived from the flight
// script so the set pieces are where the rail is when the music says so.
// This is the spine for the environment leaves — they build what this file
// places, and decide nothing about position or schedule themselves.

/** A build frame: x = right, y = up, −z = ahead along the pass. */
export type BuildFrame = {
  origin: Vector3;
  right: Vector3;
  up: Vector3;
  forward: Vector3;
  matrix: Matrix4;
  /** World point for frame coordinates (right, up, ahead). */
  point(right: number, up: number, ahead: number): Vector3;
};

function buildFrame(origin: Vector3, forward: Vector3): BuildFrame {
  const f = forward.clone().setY(0).normalize();
  const up = new Vector3(0, 1, 0);
  const right = new Vector3().crossVectors(f, up).normalize();
  const matrix = new Matrix4().makeBasis(right, up, f.clone().negate()).setPosition(origin);
  return {
    origin: origin.clone(),
    right,
    up,
    forward: f,
    matrix,
    point: (x, y, ahead) => origin.clone().addScaledVector(right, x).addScaledVector(up, y).addScaledVector(f, ahead),
  };
}

function frameAt(time: number) {
  const frame = flightFrame(time);
  return buildFrame(frame.position, frame.tangent);
}

/** Distance flown between two run times: how far ahead of frame `from` the camera is at `to`. */
export function aheadBetween(from: number, to: number) {
  return flightDistanceAt(to) - flightDistanceAt(from);
}

/** Beat times inside [from, to): structure placed on these passes the canopy exactly on the beat. */
export function beatTimes(from: number, to: number, everyBeats = 1) {
  const times: number[] = [];
  const first = Math.ceil(from / BROADSIDE_BEAT - 1e-6);
  for (let beat = first; beat * BROADSIDE_BEAT < to; beat += 1) {
    if (beat % everyBeats === 0) times.push(beat * BROADSIDE_BEAT);
  }
  return times;
}

// ---- the home flagship: launch deck -------------------------------------------------

export const HOME = {
  frame: frameAt(0),
  trenchHalfWidth: 8,
  floorY: -2.6,
  rimY: 3.4,
  /** How far ahead of the start the bow ends. */
  bowAhead: 64,
  bayBehind: 30,
  hullLength: 360,
  hullBeam: 88,
};

// ---- the friendly cruiser whose flank the fast run follows --------------------------

const FLANK_START = FLANK_TIME;
const FLANK_END = bar(14.75);

export const FLANK = {
  frame: frameAt(FLANK_START),
  wallX: FLANK_WALL_X - 1,
  shelfY: FLANK_SHELF_Y,
  ledgeY: -14,
  sternBehind: 46,
  runLength: aheadBetween(FLANK_START, FLANK_END),
  bowBeyond: 36,
  beam: 64,
  /** One broadside battery every half bar of the run. */
  batteryTimes: Array.from({ length: 8 }, (_, index) => bar(11 + index * 0.5)),
  ribTimes: beatTimes(bar(10.4), FLANK_END),
};

/** Times at which the whole flank fires together (the bar lines), and each battery fires as it passes overhead. */
export const BROADSIDE_SALVO_TIMES = [bar(11), bar(12), bar(13), bar(14)];

// The enemy cruiser on the receiving end, off to starboard of the flank run.
export const FLANK_VICTIM = {
  position: FLANK.frame.point(118, 14, 150),
  yawDegrees: 172,
  spec: { length: 230, beam: 58, height: 34 },
};

// ---- the enemy carrier whose belly comes next ------------------------------------------

const BELLY_MID = bar(17.3);

export const CARRIER = {
  frame: frameAt(BELLY_MID),
  ceilingY: BELLY_CEILING_Y,
  keelX: BELLY_KEEL_X,
  keelBottomY: -11,
  /** The carrier points back up the rail: its prow is behind this frame, its stern ahead. */
  prowBehind: 62,
  sternAhead: aheadBetween(BELLY_MID, bar(19.3)) + 7,
  ribTimes: beatTimes(bar(15.75), bar(19.3)),
  bayAheads: [-18, 12, 40],
};

// ---- the enemy flagship ---------------------------------------------------------------

const HULL_PASS_START = bar(22.3);
const HULL_PASS_END = bar(27.75);
const TRENCH_START = bar(31.6);

const passStart = flightPoint(HULL_PASS_START);
const trenchPoint = flightPoint(bar(33));
const coreCamera = flightPoint(FINALE_TIME);

// The dreadnought is built in a frame whose origin sits on the trench
// centreline at deck height, abeam the start of the first pass; "ahead" runs
// aft, the way the first pass flies.
const dreadOrigin = new Vector3(trenchPoint.x, passStart.y + HULL_DECK_Y, passStart.z);

export const DREADNOUGHT = {
  frame: buildFrame(dreadOrigin, new Vector3(0, 0, -1)),
  /** Frame-x of the first pass (negative: to port of the trench). */
  passX: passStart.x - trenchPoint.x,
  passY: -HULL_DECK_Y,
  passLength: aheadBetween(HULL_PASS_START, HULL_PASS_END),
  trenchHalfWidth: 9,
  trenchDepth: dreadOrigin.y - trenchPoint.y + 6,
  trenchPathDepth: dreadOrigin.y - trenchPoint.y,
  /** Ahead-coordinate (aft) of the stern face, where the trench mouth opens. */
  sternAhead: passStart.z - flightPoint(TRENCH_START).z + 34,
  /** Ahead-coordinate of the bulkhead the cores are mounted on. */
  coreAhead: passStart.z - (coreCamera.z + CORE_STANDOFF) - 1.4,
  chamberLength: 30,
  chamberHalfWidth: 17,
  bowAhead: -78,
  halfBeam: 56,
  deckRibTimes: beatTimes(HULL_PASS_START - 0.4, HULL_PASS_END + 0.4),
  trenchRibTimes: beatTimes(bar(31.35), bar(35.9)),
  /** Hull splits here (ahead-coordinates) when the cores go. */
  breakAheads: [58, 150] as const,
  center: new Vector3(trenchPoint.x, dreadOrigin.y, passStart.z - 95),
};

// ---- the wreck the eye of the battle drifts past ------------------------------------------

export const EYE_WRECK = {
  position: flightPoint(bar(20.4), -30, 27, 76),
  yawDegrees: 38,
  rollDegrees: 24,
};

// ---- the line: everything else slugging it out -------------------------------------------

export type LineShip = {
  side: 'home' | 'enemy';
  position: readonly [number, number, number];
  yawDegrees: number;
  rollDegrees?: number;
  length: number;
  beam: number;
  height: number;
};

// No neat formation: the two lines have run through each other. Home ships
// mostly point down −Z (yaw 0), enemy ships mostly back up it (yaw 180), and
// several sit close enough to the rail that the gaps are real gaps.
export const LINE_SHIPS: readonly LineShip[] = [
  // The gaps: ships the S-turns and corkscrews thread between.
  { side: 'home', position: [-66, -6, -150], yawDegrees: 8, length: 190, beam: 46, height: 28 },
  { side: 'enemy', position: [64, 38, -240], yawDegrees: 166, rollDegrees: -8, length: 170, beam: 50, height: 30 },
  { side: 'enemy', position: [-86, -28, -318], yawDegrees: 196, rollDegrees: 10, length: 200, beam: 56, height: 32 },
  { side: 'home', position: [44, -22, -372], yawDegrees: -14, rollDegrees: 6, length: 180, beam: 44, height: 26 },
  { side: 'enemy', position: [-92, 36, -416], yawDegrees: 150, length: 150, beam: 44, height: 26 },
  // The wider engagement.
  { side: 'home', position: [150, 46, -90], yawDegrees: -6, length: 230, beam: 54, height: 30 },
  { side: 'home', position: [-210, 60, -260], yawDegrees: 12, length: 250, beam: 60, height: 34 },
  { side: 'home', position: [230, -70, -420], yawDegrees: -20, rollDegrees: -5, length: 210, beam: 50, height: 28 },
  { side: 'home', position: [-260, -80, -620], yawDegrees: 18, length: 240, beam: 56, height: 32 },
  { side: 'home', position: [-150, 110, -840], yawDegrees: 30, rollDegrees: 12, length: 200, beam: 48, height: 28 },
  { side: 'home', position: [330, 90, -150], yawDegrees: -12, length: 260, beam: 62, height: 34 },
  { side: 'home', position: [-380, 10, -30], yawDegrees: 6, length: 280, beam: 64, height: 36 },
  { side: 'enemy', position: [250, 70, -640], yawDegrees: 200, length: 240, beam: 62, height: 34 },
  { side: 'enemy', position: [-170, 50, -520], yawDegrees: 158, rollDegrees: -6, length: 210, beam: 54, height: 30 },
  { side: 'enemy', position: [330, -40, -860], yawDegrees: 214, length: 260, beam: 66, height: 36 },
  { side: 'enemy', position: [-40, -110, -980], yawDegrees: 170, rollDegrees: 8, length: 230, beam: 58, height: 32 },
  { side: 'enemy', position: [-230, 20, -1120], yawDegrees: 140, length: 250, beam: 62, height: 34 },
  { side: 'enemy', position: [420, 130, -1180], yawDegrees: 196, length: 280, beam: 70, height: 38 },
  { side: 'enemy', position: [40, 150, -1330], yawDegrees: 184, rollDegrees: -10, length: 260, beam: 64, height: 36 },
  { side: 'enemy', position: [300, -130, -1300], yawDegrees: 168, length: 220, beam: 56, height: 32 },
  { side: 'enemy', position: [-420, 110, -760], yawDegrees: 132, length: 240, beam: 60, height: 34 },
  { side: 'enemy', position: [560, 20, -700], yawDegrees: 222, length: 230, beam: 58, height: 32 },
  { side: 'home', position: [470, -20, -380], yawDegrees: -24, length: 220, beam: 52, height: 30 },
  { side: 'home', position: [-480, -60, -400], yawDegrees: 22, length: 230, beam: 56, height: 32 },
];

// ---- the last shot: where the pull-out comes to rest -------------------------------------

const endFrame = flightFrame(59.99);
/** The run ends looking down the rail's last tangent, so the cinematic is solved back from it. */
export const PULLOUT = {
  /** Unit look direction of the final frame (the rail's last tangent). */
  direction: endFrame.tangent.clone().normalize(),
  /** First frame after the cut: close over the dreadnought's back. */
  start: DREADNOUGHT.center.clone().add(new Vector3(-58, 44, 150)),
  /** Rest position: far enough back that both lines and the home flagship's bow are in frame. */
  rest: DREADNOUGHT.center.clone().add(new Vector3(-30, 330, 1270)),
};
