import type { LevelDefinition } from '../../engine/types';
import { createLockOnRunner } from '../../engine/lock-on-runner';
import { createAudio } from './audio';
import { createStrandlineGameplay } from './gameplay';
import { BPM, MARKERS, STRANDLINE_SPAWN_SYNC, TIME } from './timing';
import { createVisuals } from './visuals';
import { palette } from './visuals/palette';

export const strandline: LevelDefinition = {
  id: 'strandline-c3jl',
  title: 'Strandline',
  description: 'Bank through the luminous tentacles of a giant jellyfish. Break the broods feeding the web at its crown and tear the parent parasite loose.',
  bpm: BPM,
  markers: MARKERS,
  sections: STRANDLINE_SPAWN_SYNC.sections.map(({ name, fromBar }) => ({ name, time: TIME.bar(fromBar) })),
  post: {
    clearColor: palette.abyss,
    bloom: { strength: 0.46, threshold: 0.64, radius: 0.28 },
    vignette: { inner: 0.38, outer: 1.12, strength: 0.28 },
  },
  createAudio,
  createRuntime({ scene, camera, canvas, bus, hud, onPause, onFullscreen, startTip }) {
    const gameplay = createStrandlineGameplay(bus, text => hud.setCallout(text));
    const visuals = createVisuals(bus, scene, camera);
    const game = createLockOnRunner({
      scene, camera, canvas, bus, hud, onPause, onFullscreen, startTip,
      level: gameplay,
      visuals: visuals.factories,
    });

    return {
      update(dt) {
        game.update(dt);
        visuals.update(dt, gameplay.state);
      },
      dispose() {
        game.dispose();
        visuals.dispose();
        gameplay.dispose();
      },
    };
  },
};
