import type { LevelDefinition } from '../../engine/types';
import { createLockOnRunner } from '../../engine/lock-on-runner';
import { createAudio } from './audio';
import { createEngagement } from './gameplay';
import { BPM, markers } from './timing';
import { createVisuals } from './visuals';

export const broadsideLevel: LevelDefinition = {
  id: 'broadside-mtiu',
  title: 'Broadside',
  description: 'Launch into a fleet engagement under a magenta nebula. Ride a friendly broadside, rake the enemy keel, then break the flagship in two attack passes.',
  bpm: BPM,
  markers,
  sections: [
    { name: 'Launch deck', time: markers.launch },
    { name: 'Fleet merge', time: markers.merge },
    { name: 'Friendly broadside', time: markers.broadside },
    { name: 'Enemy keel', time: markers.keel },
    { name: 'The eye', time: markers.eye },
    { name: 'Shield generators', time: markers.shield },
    { name: 'Escort breakout', time: markers.turn },
    { name: 'Power trench', time: markers.trench },
    { name: 'Withdrawal', time: markers.withdrawal },
  ],
  post: {
    clearColor: 0x0c0616,
    bloom: { strength: 0.48, threshold: 0.72, radius: 0.25 },
    vignette: { inner: 0.37, outer: 1.18, strength: 0.48 },
  },
  createAudio,
  createRuntime({ scene, camera, canvas, bus, hud, onPause, onFullscreen, startTip }) {
    const originalFar = camera.far;
    const originalFov = camera.fov;
    camera.far = 9000;
    camera.updateProjectionMatrix();
    const engagement = createEngagement(bus, hud, originalFov);
    const visuals = createVisuals(scene, camera, bus, engagement.state);
    const game = createLockOnRunner({
      scene, camera, canvas, bus, hud, onPause, onFullscreen,
      startTip: [startTip, 'Right-click to undo your last lock.'].filter(Boolean).join(' '),
      level: engagement.level,
      visuals: visuals.factories,
    });

    return {
      update(dt) {
        game.update(dt);
        visuals.update(dt);
      },
      dispose() {
        game.dispose();
        visuals.dispose();
        engagement.dispose();
        camera.far = originalFar;
        camera.fov = originalFov;
        camera.updateProjectionMatrix();
      },
    };
  },
};
