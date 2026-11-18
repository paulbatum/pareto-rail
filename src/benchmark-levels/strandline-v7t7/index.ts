import type { LevelDefinition } from '../../engine/types';
import { createCameraFeel } from '../../engine/camera-feel';
import { createLockOnRunner } from '../../engine/lock-on-runner';
import { createAudio } from './audio';
import { createStrandlineGameplay } from './gameplay';
import { storyFor } from './story';
import { BAR_SECONDS, STRANDLINE_BARS, STRANDLINE_BPM, STRANDLINE_MARKERS, STRANDLINE_RUN_SECTIONS, bar } from './timing';
import {
  createEnemyMesh,
  createEnvironment,
  createProjectileMesh,
  createReticle,
  installVisualEventHandlers,
  setEnemyDenied,
  setEnemyLocked,
  setReticleActive,
  updateCameraEffects,
  updateVisuals,
} from './visuals';
import { composeStrandlineOutput } from './visuals/post-fx';

// The pull-back ends some 330 units out with the whole animal in frame; the
// shared camera's far plane is 500, which would shave the strand tips off on
// narrow windows.
const FAR_PLANE = 2000;

export const strandlineV7t7Level: LevelDefinition = {
  id: 'strandline-v7t7',
  title: 'Strandline',
  description: 'Thread the glowing strands of a gigantic jellyfish and free it from the parasites clamped onto it.',
  bpm: STRANDLINE_BPM,
  markers: STRANDLINE_MARKERS,
  sections: STRANDLINE_RUN_SECTIONS.map((section) => ({ name: section.name, time: bar(section.fromBar) })),
  debugSelector: {
    queryParam: 'scenario',
    label: 'Scenario',
    options: [{ id: 'finale', title: 'Auto-clear the parent at bar 21 (finale preview)' }],
  },
  post: {
    clearColor: 0x06283c,
    // NB: the shared post pipeline passes `threshold` to the bloom node's
    // radius slot and `radius` to its luminance-threshold slot. These values
    // are chosen for that mapping: a 0.8 luminance threshold keeps sunlit
    // water and the body of the strands out of the bloom, so only cores,
    // pulses, and the player's light flare.
    bloom: { strength: 0.7, threshold: 0.45, radius: 0.8 },
    vignette: { inner: 0.36, outer: 1.12, strength: 0.6 },
    composeOutput: composeStrandlineOutput,
  },
  createAudio,
  createRuntime({ scene, camera, canvas, bus, hud, onPause, onFullscreen, startTip, debugValue }) {
    const previousFar = camera.far;
    camera.far = FAR_PLANE;
    camera.updateProjectionMatrix();

    const cameraFeel = createCameraFeel(camera);
    const story = storyFor(bus);
    story.reset();
    createEnvironment(scene, bus);
    installVisualEventHandlers(bus, scene, cameraFeel);

    // Narration: a handful of lines, only where the fight changes shape.
    let now = 0;
    let runTime = 0;
    let calloutUntil = -1;
    const say = (message: string, seconds: number) => {
      hud.setCallout(message);
      calloutUntil = now + seconds;
    };
    const timed = [
      { at: 0.9, text: 'FREE THE STRANDS', hold: 2.6 },
      { at: bar(STRANDLINE_BARS.emergence) + BAR_SECONDS * 0.35, text: 'THE CROWN', hold: 1.8 },
    ];
    let nextTimed = 0;
    bus.on('runstart', () => {
      runTime = 0;
      nextTimed = 0;
      calloutUntil = -1;
      hud.setCallout('');
    });
    story.on('pump', ({ wave }) => {
      if (wave === 0) say('KILL THE BROOD — STARVE THE WEB', 3.2);
    });
    story.on('ringdead', ({ ringsLeft }) => {
      if (ringsLeft > 0) say(`WEB DYING BACK — ${ringsLeft} RING${ringsLeft === 1 ? '' : 'S'} LEFT`, 2.2);
    });
    story.on('bare', () => say("IT'S BARE — TEAR IT LOOSE", 3.0));
    story.on('lost', () => say('THE PARENT KEEPS THE CROWN', 4.0));

    const game = createLockOnRunner({
      scene,
      camera,
      canvas,
      bus,
      hud,
      onPause,
      onFullscreen,
      startTip,
      level: {
        ...createStrandlineGameplay(bus, { scenario: debugValue }),
        updateCameraEffects,
      },
      visuals: {
        createEnemyMesh,
        setEnemyLocked,
        setEnemyDenied,
        createProjectileMesh,
        createReticle,
        setReticleActive,
      },
    });

    return {
      update(dt, elapsed) {
        now = elapsed;
        game.update(dt);
        const running = game.state === 'running';
        if (running) {
          runTime += dt;
          while (nextTimed < timed.length && runTime >= timed[nextTimed].at) {
            say(timed[nextTimed].text, timed[nextTimed].hold);
            nextTimed += 1;
          }
        }
        if (calloutUntil >= 0 && elapsed >= calloutUntil) {
          calloutUntil = -1;
          hud.setCallout('');
        }
        updateVisuals(dt, { camera, elapsed, running });
      },
      dispose() {
        cameraFeel.dispose();
        game.dispose();
        camera.far = previousFar;
        camera.updateProjectionMatrix();
      },
    };
  },
};
