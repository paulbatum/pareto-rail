import { createCameraFeel } from '../../engine/camera-feel';
import { createLockOnRunner } from '../../engine/lock-on-runner';
import type { LevelDefinition } from '../../engine/types';
import { createAudio } from './audio';
import { createStrandlineGameplay, STRANDLINE_SPEED_PROFILE } from './gameplay';
import { createStrandlineRunState, updateJellyfishAnchors } from './state';
import {
  STRANDLINE_BARS,
  STRANDLINE_BPM,
  STRANDLINE_DURATION,
  STRANDLINE_MARKERS,
  STRANDLINE_SECTIONS,
  STRANDLINE_TIME,
} from './timing';
import { createStrandlineVisuals } from './visuals';
import { composeStrandlineOutput } from './visuals/post-fx';

const WIDE_SWING_CALLOUT_AT = STRANDLINE_TIME.bar(STRANDLINE_BARS.wideSwing) + 1.0;
const DIVE_BACK_CALLOUT_AT = STRANDLINE_TIME.bar(STRANDLINE_BARS.diveBack) + 0.2;

export const strandlineGcb3Level: LevelDefinition = {
  id: 'strandline-gcb3',
  title: 'Strandline',
  description: 'Weave through the glowing trailing tentacles of a colossal jellyfish to tear a violet parasite infestation from its crown.',
  bpm: STRANDLINE_BPM,
  markers: STRANDLINE_MARKERS,
  sections: STRANDLINE_SECTIONS.map((section) => ({
    name: section.name,
    time: STRANDLINE_TIME.bar(section.fromBar),
  })),
  post: {
    clearColor: 0x04243a,
    bloom: { strength: 0.72, threshold: 0.62, radius: 0.28 },
    vignette: { inner: 0.34, outer: 1.08, strength: 0.45 },
    composeOutput: composeStrandlineOutput,
  },
  createAudio,
  createRuntime({ scene, camera, canvas, bus, hud, onPause, onFullscreen, startTip }) {
    const state = createStrandlineRunState();
    const cameraFeel = createCameraFeel(camera);
    const visuals = createStrandlineVisuals(scene, bus, state, cameraFeel);

    let runTime = 0;
    let now = 0;
    let calloutUntil = -1;
    let nextTimedCallout = 0;

    const say = (message: string, seconds: number) => {
      hud.setCallout(message);
      calloutUntil = now + seconds;
    };

    const timedCallouts = [
      { at: WIDE_SWING_CALLOUT_AT, text: 'THE BELL', hold: 2.2 },
      { at: DIVE_BACK_CALLOUT_AT, text: 'INTO THE STRANDS', hold: 2.0 },
    ];

    const gameplay = createStrandlineGameplay(
      bus,
      state,
      (tierRemoved, remaining, position) => {
        visuals.triggerWebbingDieback(tierRemoved, remaining, position);
        if (remaining > 0) {
          say(`WEBBING RECEDING (${3 - remaining}/3)`, 1.9);
        }
      },
    );

    const unsubRunStart = bus.on('runstart', () => {
      runTime = 0;
      nextTimedCallout = 0;
      calloutUntil = -1;
      hud.setCallout('');
    });

    const unsubBossPhase = bus.on('bossphase', ({ phase }) => {
      if (phase === 'summoned') say('THE CROWN — CLEAR THE BROODS', 2.8);
      else if (phase === 'exposed') say('PARENT EXPOSED — TEAR IT LOOSE', 2.6);
      else if (phase === 'destroyed') say('STRANDS CLEAN — DRIFT FREE', 4.5);
    });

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
        ...gameplay,
        updateAttractCamera: visuals.updateAttractCamera,
        updateCameraEffects: visuals.updateCameraEffects,
      },
      visuals: {
        createEnemyMesh: visuals.createEnemyMesh,
        setEnemyLocked: visuals.setEnemyLocked,
        setEnemyDenied: visuals.setEnemyDenied,
        createProjectileMesh: visuals.createProjectileMesh,
        createReticle: visuals.createReticle,
        setReticleActive: visuals.setReticleActive,
      },
    });

    return {
      update(dt, elapsed) {
        now = elapsed;
        const running = game.state === 'running';
        if (running) {
          runTime = Math.min(STRANDLINE_DURATION, runTime + dt);
          updateJellyfishAnchors(state, runTime);
          while (nextTimedCallout < timedCallouts.length && runTime >= timedCallouts[nextTimedCallout].at) {
            const c = timedCallouts[nextTimedCallout];
            say(c.text, c.hold);
            nextTimedCallout += 1;
          }
        } else {
          updateJellyfishAnchors(state, 0);
        }

        if (calloutUntil >= 0 && elapsed >= calloutUntil) {
          calloutUntil = -1;
          hud.setCallout('');
        }

        game.update(dt);

        const runProgress = running ? STRANDLINE_SPEED_PROFILE.runProgress(runTime, STRANDLINE_DURATION) : 0;
        visuals.update(dt, elapsed, runTime, runProgress, running);
      },
      dispose() {
        unsubRunStart();
        unsubBossPhase();
        visuals.dispose();
        cameraFeel.dispose();
        game.dispose();
      },
    };
  },
};
