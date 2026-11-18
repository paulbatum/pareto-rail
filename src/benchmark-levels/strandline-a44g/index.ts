import type { LevelDefinition } from '../../engine/types';
import { createLockOnRunner } from '../../engine/lock-on-runner';
import { createAudio } from './audio';
import { BPM, createStrandlineGameplay, time } from './gameplay';
import { createVisuals } from './visuals';

export const strandline: LevelDefinition = {
  id: 'strandline-a44g',
  title: 'Strandline',
  bpm: BPM,
  description:
    'Follow the golden threads to the crown of a giant jellyfish and unpick the colony feeding on its pulse.',
  markers: time.markers({ filaments: 0, greenMoon: 7, undertow: 11, crown: 16, lastBrood: 19.5 }),
  post: {
    clearColor: 0x174a65,
    bloom: { strength: 0.36, threshold: 0.83, radius: 0.24 },
    vignette: { inner: 0.39, outer: 1.05, strength: 0.25 },
  },
  createAudio,
  createRuntime(context) {
    const { bus, scene, camera, hud } = context;
    const level = createStrandlineGameplay(bus);
    const visuals = createVisuals(scene, camera, bus, hud);
    const startTip = [context.startTip, 'Right-click to undo a lock.'].filter(Boolean).join(' ');
    const game = createLockOnRunner({ ...context, startTip, level, visuals: visuals.factories });
    return {
      update(dt) {
        game.update(dt);
        visuals.update(dt);
      },
      dispose() {
        game.dispose();
        visuals.dispose();
      },
    };
  },
};
