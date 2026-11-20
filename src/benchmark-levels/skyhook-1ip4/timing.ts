import { createMusicTime } from '../../engine/music-time';
import { createSpeedProfile } from '../../engine/speed-profile';

export const BPM = 120;
export const TIME = createMusicTime(BPM);
export const BARS = { weather: 0, breakout: 7, rarefied: 14, orbit: 18, contact: 20, approach: 27, dock: 29, end: 30 };
export const MARKERS = TIME.markers(BARS);
export const DURATION = MARKERS.end;
export const RAIL_LENGTH = 1080;
export const TETHER_X = 3.05;
export const TETHER_Y = -3.8;
export const HULL = 5;
export const GRIP_STAGES = [4, 4, 3];
export const TOTAL_GRIP = GRIP_STAGES.reduce((total, health) => total + health, 0);
export const BREACH_TIME = TIME.bar(26, 3.5);
export const BOSS_STAGE_TIMES = [MARKERS.contact + 0.55, TIME.bar(22, 1), TIME.bar(24, 1)];
export const SPEED = createSpeedProfile([
  [0, 0.74], [4, 0.95], [12, 0.96], [14.5, 1.45], [20, 1.20], [30, 1.18],
  [38, 1.00], [54, 1.00], [56, 0.78], [58, 0.23], [60, 0],
], DURATION);
export const railZ = (seconds: number) => -RAIL_LENGTH * SPEED.runProgress(seconds);
