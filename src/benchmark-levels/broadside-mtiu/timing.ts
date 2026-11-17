import { createMusicTime } from '../../engine/music-time';

export const BPM = 120;
export const music = createMusicTime(BPM);
export const bars = {
  launch: 0, merge: 2, broadside: 6, keel: 11, eye: 15,
  shield: 18, turn: 22, trench: 25, withdrawal: 28, end: 30,
} as const;

export const markers = music.markers(bars);
export const duration = markers.end;
