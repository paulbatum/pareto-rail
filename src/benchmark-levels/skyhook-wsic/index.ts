import type { LevelDefinition } from '../../engine/types';
import { createCameraFeel } from '../../engine/camera-feel';
import { createLockOnRunner } from '../../engine/lock-on-runner';
import { createAudio } from './audio';
import { createAutopilot } from './autopilot';
import { breaker } from './breaker';
import { createSkyhookWsicGameplay } from './gameplay';
import {
  BREAKOUT_TIME,
  CONTACT_TIME,
  DOCK_TIME,
  IN_RANGE_TIME,
  SKYHOOK_MARKERS,
  SKYHOOK_RUN_SECTIONS,
  SKYHOOK_TIME,
  SKYHOOK_WSIC_BPM,
  SKYHOOK_WSIC_RUN_DURATION,
  bar,
} from './timing';
import {
  bindCameraFeel,
  createEnemyMesh,
  createEnvironment,
  createProjectileMesh,
  createReticle,
  disposeVisuals,
  installVisualEventHandlers,
  relaxCameraFeel,
  setEnemyDenied,
  setEnemyLocked,
  setReticleActive,
  updateCameraFeel,
  updateVisuals,
} from './visuals';
import { composeSkyhookOutput } from './visuals/post-fx';

export const skyhookWsicLevel: LevelDefinition = {
  id: 'skyhook-wsic',
  title: 'Skyhook',
  description: 'Ride gun for a space-elevator climber: out of the storm, into the black, and up to the station.',
  bpm: SKYHOOK_WSIC_BPM,
  markers: SKYHOOK_MARKERS,
  debugSelector: { queryParam: 'debugPilot', label: 'Pilot', options: [{ id: 'auto', title: 'Autopilot gunner' }] },
  sections: SKYHOOK_RUN_SECTIONS.map((section) => ({ name: section.name, time: SKYHOOK_TIME.bar(section.fromBar) })),
  post: {
    clearColor: 0x1c2026,
    // Only lamps, tracers and sparks are meant to bloom: the threshold sits
    // above sunlit white paneling and cloud tops so the bright sky never washes out.
    bloom: { strength: 0.62, threshold: 0.94, radius: 0.32 },
    vignette: { inner: 0.42, outer: 1.18, strength: 0.42 },
    composeOutput: composeSkyhookOutput,
  },
  createAudio,
  createRuntime({ scene, camera, canvas, bus, hud, onPause, onFullscreen, startTip, debugValue }) {
    const cameraFeel = createCameraFeel(camera);
    createEnvironment(scene, camera);
    bindCameraFeel(cameraFeel);
    installVisualEventHandlers(bus, scene);

    // Narration: altitude bands and the fight's beats, called from the clock and the bus.
    let now = 0;
    let runTime = 0;
    let calloutUntil = -1;
    let nextCallout = 0;
    let clampsLeft = 0;
    let coreId = -1;
    const say = (message: string, seconds: number) => {
      hud.setCallout(message);
      calloutUntil = now + seconds;
    };
    const timedCallouts = [
      { at: 0.4, text: 'KEEP THEM OFF THE CLIMBER', hold: 2.6 },
      { at: BREAKOUT_TIME - 1.3, text: 'CLOUD DECK', hold: 1.2 },
      { at: BREAKOUT_TIME + 0.5, text: 'CLEAR AIR', hold: 1.8 },
      { at: bar(12), text: 'AIR THINNING', hold: 1.8 },
      { at: bar(16), text: 'VACUUM', hold: 1.8 },
      { at: CONTACT_TIME + 0.15, text: 'CONTACT ON THE TETHER — ABOVE', hold: 3.0 },
      { at: IN_RANGE_TIME, text: 'BREAKER IN RANGE — SHOOT THE CLAMPS', hold: 2.6 },
      { at: DOCK_TIME + 0.4, text: 'STATION HAS YOU', hold: 2.4 },
      { at: SKYHOOK_WSIC_RUN_DURATION - 0.9, text: 'DOCKED', hold: 3 },
    ];

    bus.on('runstart', () => {
      runTime = 0;
      nextCallout = 0;
      clampsLeft = 0;
      coreId = -1;
      calloutUntil = -1;
      hud.setCallout('');
    });
    bus.on('spawn', ({ enemyId, kind }) => {
      if (kind === 'clamp') clampsLeft += 1;
      if (kind === 'breaker') {
        coreId = enemyId;
        say('JAWS OPEN — HIT THE CORE', 2.4);
      }
    });
    bus.on('kill', ({ enemyId }) => {
      if (enemyId === coreId) say('BREAKER SCRAPPED — LINE IS CLEAR', 3.2);
    });
    bus.on('stage', ({ enemyId }) => {
      if (enemyId === coreId) say('CORE CRACKED — ALL SIX, FINISH IT', 2.6);
    });
    bus.on('volley', () => {
      // Clamp count is read after the volley resolves so one line covers a multi-kill.
      const alive = breaker.clampsAlive;
      if (clampsLeft > 0 && alive < clampsLeft) {
        clampsLeft = alive;
        if (alive > 0) say(`${alive} CLAMP${alive === 1 ? '' : 'S'} LEFT`, 1.4);
        else if (coreId < 0) say('IT IS HANGING BY ITS JAWS', 2.2);
      }
    });

    const gameplay = createSkyhookWsicGameplay(bus);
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
        updateCameraEffects(context) {
          gameplay.updateCameraEffects?.(context);
          updateCameraFeel(context.dt, context.runTime);
        },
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

    const autopilot = debugValue === 'auto' ? createAutopilot(bus, scene, camera, canvas) : null;

    return {
      update(dt, elapsed) {
        now = elapsed;
        autopilot?.update(dt);
        const wasRunning = game.state === 'running';
        if (wasRunning) {
          runTime = Math.min(SKYHOOK_WSIC_RUN_DURATION, runTime + dt);
          while (nextCallout < timedCallouts.length && runTime >= timedCallouts[nextCallout].at) {
            const callout = timedCallouts[nextCallout];
            // The dock lines only make sense if there is still a car to dock.
            const docking = callout.at >= DOCK_TIME;
            if (!docking || breaker.killedAt >= 0) say(callout.text, callout.hold);
            nextCallout += 1;
          }
        }
        if (calloutUntil >= 0 && elapsed >= calloutUntil) {
          calloutUntil = -1;
          hud.setCallout('');
        }
        game.update(dt);
        if (game.state !== 'running') relaxCameraFeel(dt);
        updateVisuals(dt, { camera, elapsed, runTime, phase: game.state });
      },
      dispose() {
        game.dispose();
        cameraFeel.dispose();
        disposeVisuals();
      },
    };
  },
};
