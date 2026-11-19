import type { LevelDefinition } from '../../engine/types';
import { createCameraFeel } from '../../engine/camera-feel';
import { createLockOnRunner } from '../../engine/lock-on-runner';
import { createAudio } from './audio';
import {
  CLOUD_BREAK_TIME,
  createSkyhookGameplay,
  DOCKING_TIME,
  getSkyhookTelemetry,
  MESOSPHERE_TIME,
  SKYHOOK_BPM,
  STRATOSPHERE_TIME,
} from './gameplay';
import { SKYHOOK_MARKERS, SKYHOOK_RUN_SECTIONS, SKYHOOK_TIME } from './timing';
import {
  createEnemyMesh,
  createEnvironment,
  createProjectileMesh,
  createReticle,
  disposeVisuals,
  installVisualEventHandlers,
  setEnemyDenied,
  setEnemyLocked,
  setReticleActive,
  updateCameraEffects as updateSkyhookCameraEffects,
  updateVisuals,
} from './visuals';
import { composeSkyhookOutput } from './visuals/post-fx';

export const skyhook7aemLevel: LevelDefinition = {
  id: 'skyhook-7aem',
  title: 'Skyhook',
  description: 'Defend a space-elevator climber car from storm deck to orbital dock.',
  bpm: SKYHOOK_BPM,
  markers: SKYHOOK_MARKERS,
  sections: SKYHOOK_RUN_SECTIONS.map((section) => ({
    name: section.name,
    time: SKYHOOK_TIME.bar(section.fromBar),
  })),
  post: {
    clearColor: 0x4f5b68,
    // Restrained utilitarian bloom: highlights beacons & tungsten lamps without neon wash.
    bloom: { strength: 0.42, threshold: 0.85, radius: 0.16 },
    vignette: { inner: 0.42, outer: 1.08, strength: 0.48 },
    composeOutput: composeSkyhookOutput,
  },
  createAudio,
  createRuntime({ scene, camera, canvas, bus, hud, onPause, onFullscreen, startTip }) {
    const cameraFeel = createCameraFeel(camera);
    createEnvironment(scene);
    const uninstallVisualHandlers = installVisualEventHandlers(bus, scene, cameraFeel);
    const skyhookGameplay = createSkyhookGameplay(bus);

    let runTime = 0;
    let now = 0;
    let calloutUntil = -1;
    let nextCallout = 0;

    const say = (message: string, seconds: number) => {
      hud.setCallout(message);
      calloutUntil = now + seconds;
    };

    const timedCallouts = [
      { at: 0.6, text: 'ASCENT ENGAGED — DEFEND THE CLIMBER', hold: 2.4 },
      { at: CLOUD_BREAK_TIME - 0.5, text: 'CLOUD DECK BREAKTHROUGH', hold: 2.2 },
      { at: STRATOSPHERE_TIME + 0.4, text: 'STRATOSPHERE — AIR THINNING', hold: 2.0 },
      { at: MESOSPHERE_TIME, text: 'KARMAN LINE — VACUUM CONTACTS', hold: 2.2 },
      { at: DOCKING_TIME + 0.4, text: 'ORBITAL ANCHOR — BAY DOORS OPEN', hold: 2.6 },
      { at: 58.2, text: 'CLIMBER DOCKED', hold: 2.2 },
      { at: 999, text: '', hold: 0 },
    ];

    const offRunStart = bus.on('runstart', () => {
      runTime = 0;
      nextCallout = 0;
      calloutUntil = -1;
      hud.setCallout('');
    });

    const offBossPhase = bus.on('bossphase', ({ phase }) => {
      if (phase === 'summoned') say('TETHER CONTACT ABOVE — THE DERRICK DESCENDS', 3.0);
      else if (phase === 'exposed') say('CLAMPS BROKEN — WINCH CORE EXPOSED', 2.4);
      else if (phase === 'destroyed') say('DERRICK DESTROYED — CLEAR FOR DOCKING', 3.4);
    });

    const offPlayerHit = bus.on('playerhit', ({ healthRemaining }) => {
      if (healthRemaining <= 0) say('CLIMBER HULL LOST', 2.5);
      else say(`CLIMBER HULL IMPACT — ${healthRemaining}/4`, 1.4);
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
        ...skyhookGameplay,
        updateCameraEffects({ camera: cam, runTime: rt, dt }) {
          updateSkyhookCameraEffects(dt, { camera: cam, runTime: rt, running: true, feel: cameraFeel });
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

    return {
      update(dt, elapsed) {
        now = elapsed;
        const running = game.state === 'running';
        if (running) {
          runTime += dt;
          while (nextCallout < timedCallouts.length - 1 && runTime >= timedCallouts[nextCallout].at) {
            const callout = timedCallouts[nextCallout];
            say(callout.text, callout.hold);
            nextCallout += 1;
          }
        }
        if (calloutUntil >= 0 && elapsed >= calloutUntil) {
          calloutUntil = -1;
          hud.setCallout('');
        }
        game.update(dt);
        updateVisuals(dt, {
          scene,
          camera,
          elapsed,
          runTime,
          runProgress: game.runProgress,
          running,
          feel: cameraFeel,
          telemetry: getSkyhookTelemetry(),
        });
      },
      dispose() {
        offRunStart();
        offBossPhase();
        offPlayerHit();
        uninstallVisualHandlers();
        disposeVisuals(scene);
        cameraFeel.dispose();
        game.dispose();
      },
    };
  },
};
