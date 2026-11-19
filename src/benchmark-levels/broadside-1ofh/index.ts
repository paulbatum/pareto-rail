import type { LevelDefinition } from '../../engine/types';
import { createCameraFeel } from '../../engine/camera-feel';
import { createLockOnRunner } from '../../engine/lock-on-runner';
import { createAudio } from './audio';
import { BROADSIDE_BPM, createBroadsideGameplay } from './gameplay';
import { BROADSIDE_MARKERS, BROADSIDE_RUN_SECTIONS, BROADSIDE_TIME } from './timing';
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
  updateBroadsideAttractCamera,
  updateBroadsideCameraEffects,
  updateVisuals,
} from './visuals';
import { composeBroadsideOutput } from './visuals/post-fx';

export const broadside1ofhLevel: LevelDefinition = {
  id: 'broadside-1ofh',
  title: 'Broadside',
  description:
    'Launch off your flagship deck into a kilometer-scale fleet engagement backlit by a magenta-and-gold nebula, ride a friendly broadside, rake an enemy dreadnought’s belly, and break the enemy flagship in two phases.',
  bpm: BROADSIDE_BPM,
  markers: BROADSIDE_MARKERS,
  sections: BROADSIDE_RUN_SECTIONS.map((section) => ({
    name: section.name,
    time: BROADSIDE_TIME.bar(section.fromBar),
  })),
  post: {
    clearColor: 0x09040e,
    bloom: { strength: 0.64, threshold: 0.78, radius: 0.2 },
    vignette: { inner: 0.36, outer: 1.08, strength: 0.58 },
    composeOutput: composeBroadsideOutput,
  },
  createAudio,
  createRuntime({ scene, camera, canvas, bus, hud, onPause, onFullscreen, startTip }) {
    const previousFar = camera.far;
    camera.far = 2600;
    camera.updateProjectionMatrix();

    const cameraFeel = createCameraFeel(camera);
    createEnvironment(scene);
    const uninstallVisualEvents = installVisualEventHandlers(bus, scene, cameraFeel);

    const gameplay = createBroadsideGameplay(bus);

    // Space-opera tactical HUD callouts choreographed to the set pieces
    let runTime = 0;
    let now = 0;
    let calloutUntil = -1;
    let nextCallout = 0;

    const say = (text: string, hold: number) => {
      hud.setCallout(text);
      calloutUntil = now + hold;
    };

    const timedCallouts = [
      { at: BROADSIDE_TIME.bar(0, 0.2), text: 'CATAPULT LAUNCH — FLY THE GAPS', hold: 2.3 },
      { at: BROADSIDE_TIME.bar(6, 0), text: 'FRIENDLY BROADSIDE — RIDE THE FLANK', hold: 2.6 },
      { at: BROADSIDE_TIME.bar(11, 0), text: 'EYE OF THE BATTLE', hold: 2.4 },
      { at: BROADSIDE_TIME.bar(13, 0), text: 'ENEMY DREADNOUGHT — RAKE THE BELLY', hold: 2.6 },
      { at: BROADSIDE_TIME.bar(18, 0), text: 'IRON SOVEREIGN — BREAK THE SHIELDS', hold: 2.8 },
      { at: BROADSIDE_TIME.bar(24, 1.5), text: 'TRENCH DIVE — DESTROY THE POWER CORES', hold: 2.8 },
      { at: 9999, text: '', hold: 0 },
    ];

    const unsubRunStart = bus.on('runstart', () => {
      runTime = 0;
      nextCallout = 0;
      calloutUntil = -1;
      hud.setCallout('');
    });

    const unsubBossPhase = bus.on('bossphase', ({ phase }) => {
      if (phase === 'exposed') {
        say('SHIELDS DOWN — FIGHT THROUGH ESCORTS', 2.6);
      } else if (phase === 'destroyed') {
        say('IRON SOVEREIGN DESTROYED — ENEMY LINE SCATTERED', 4.8);
      }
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
        updateAttractCamera({ camera: cam, modeTime }) {
          updateBroadsideAttractCamera(cam, modeTime);
        },
        updateCameraEffects({ camera: cam, runTime: rt, runProgress, dt }) {
          updateBroadsideCameraEffects(dt, cam, rt, runProgress, cameraFeel);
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
            const c = timedCallouts[nextCallout];
            say(c.text, c.hold);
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
          running: game.state === 'running',
        });
      },
      dispose() {
        unsubRunStart();
        unsubBossPhase();
        uninstallVisualEvents();
        cameraFeel.dispose();
        disposeVisuals();
        game.dispose();
        camera.far = previousFar;
        camera.updateProjectionMatrix();
      },
    };
  },
};
