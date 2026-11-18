import type { LevelDefinition } from '../../engine/types';
import { createCameraFeel } from '../../engine/camera-feel';
import { createLockOnRunner } from '../../engine/lock-on-runner';
import { createAudio } from './audio';
import { GENERATOR_COUNT } from './flagship';
import { createBroadsideGameplay } from './gameplay';
import {
  bar,
  BROADSIDE_BPM,
  BROADSIDE_MARKERS,
  BROADSIDE_RUN_SECTIONS,
  BROADSIDE_TIME,
  CATAPULT_TIME,
  ESCORTS_TIME,
  FINALE_TIME,
  TRENCH_TIME,
} from './timing';
import {
  cinemaActive,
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
import { composeBroadsideOutput } from './visuals/post-fx';

// The battle is staged at fleet scale: the final pull-out frames both lines
// from well over a kilometre back, so the level widens the camera's depth
// range for as long as it is mounted and hands it back on dispose.
const CAMERA_NEAR = 0.3;
const CAMERA_FAR = 4200;

export const broadsideR484Level: LevelDefinition = {
  id: 'broadside-r484',
  title: 'Broadside',
  description: 'Launch off your flagship into a fleet engagement, fly the gaps between the capital ships, and break the enemy flagship.',
  bpm: BROADSIDE_BPM,
  markers: BROADSIDE_MARKERS,
  sections: BROADSIDE_RUN_SECTIONS.map((section) => ({
    name: section.name,
    time: BROADSIDE_TIME.bar(section.fromBar),
  })),
  // Dev-only preview of either ending without flying the fight (visuals and score only).
  debugSelector: {
    queryParam: 'debugFinale',
    label: 'Finale',
    options: [
      { id: 'win', title: 'Force the win at bar 34' },
      { id: 'loss', title: 'Let the cores seal' },
    ],
  },
  post: {
    clearColor: 0x04020a,
    // NB: the shared pipeline passes `threshold` to the bloom node's radius
    // slot and `radius` to its luminance threshold. So this is radius 0.3 and
    // a 0.82 threshold: the nebula and the pale hulls stay below it, and only
    // engines, veins, fire, and gunsight light bloom.
    bloom: { strength: 0.7, threshold: 0.3, radius: 0.82 },
    vignette: { inner: 0.34, outer: 1.12, strength: 0.7 },
    composeOutput: composeBroadsideOutput,
  },
  createAudio,
  createRuntime({ scene, camera, canvas, bus, hud, onPause, onFullscreen, startTip, debugValue }) {
    const originalNear = camera.near;
    const originalFar = camera.far;
    camera.near = CAMERA_NEAR;
    camera.far = CAMERA_FAR;
    camera.updateProjectionMatrix();

    const cameraFeel = createCameraFeel(camera);
    createEnvironment(scene);
    installVisualEventHandlers(bus, scene, cameraFeel);

    // Narration: the sortie's orders. Gameplay owns the fight; this only
    // watches the clock and the bus.
    let runTime = 0;
    let now = 0;
    let calloutUntil = -1;
    const say = (message: string, seconds: number) => {
      hud.setCallout(message);
      calloutUntil = now + seconds;
    };
    const timedCallouts = [
      { at: 0.05, text: 'CATAPULT ARMED', hold: 1.3 },
      { at: CATAPULT_TIME, text: 'LAUNCH', hold: 1.3 },
      { at: bar(10.7), text: 'BROADSIDE — RIDE THE FLANK', hold: 2.2 },
      { at: bar(15.3), text: 'ENEMY CARRIER — RAKE HER TURRETS', hold: 2.4 },
      { at: TRENCH_TIME + 0.2, text: 'INTO THE TRENCH', hold: 1.8 },
      { at: Number.POSITIVE_INFINITY, text: '', hold: 0 }, // sentinel; never fires
    ];
    let nextCallout = 0;
    let generatorsDown = 0;
    let shieldDown = false;
    let shieldReported = false;
    let lossReported = false;
    let destroyed = false;
    const generatorIds = new Set<number>();

    bus.on('spawn', ({ enemyId, kind }) => {
      if (kind === 'generator') generatorIds.add(enemyId);
      if (kind === 'core' && !cinemaActive()) say('POWER CORES — FINISH HER', 2.4);
    });
    bus.on('kill', ({ enemyId }) => {
      if (!generatorIds.delete(enemyId)) return;
      generatorsDown += 1;
      if (generatorsDown < GENERATOR_COUNT) say(`GENERATOR DOWN — ${generatorsDown} OF ${GENERATOR_COUNT}`, 1.5);
    });
    bus.on('bossphase', ({ phase }) => {
      if (phase === 'summoned') say('FLAGSHIP — KILL THE SHIELD GENERATORS', 2.8);
      if (phase === 'exposed') {
        shieldDown = true;
        say('SHIELD DOWN', 2.4);
      }
      if (phase === 'destroyed') {
        destroyed = true;
        say('FLAGSHIP DESTROYED', 5);
      }
    });
    bus.on('runstart', () => {
      runTime = 0;
      nextCallout = 0;
      generatorsDown = 0;
      shieldDown = false;
      shieldReported = false;
      lossReported = false;
      destroyed = false;
      generatorIds.clear();
      calloutUntil = -1;
      hud.setCallout('');
    });

    const gameplay = createBroadsideGameplay(bus);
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
        updateCameraEffects({ camera: runCamera, runTime: time, dt }) {
          updateCameraEffects({ camera: runCamera, runTime: time, dt, feel: cameraFeel });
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
          if (debugValue === 'win' && !destroyed && runTime >= bar(34)) bus.emit('bossphase', { phase: 'destroyed' });
          if (!shieldReported && runTime >= ESCORTS_TIME) {
            shieldReported = true;
            if (!shieldDown) {
              const standing = GENERATOR_COUNT - generatorsDown;
              say(`SHIELD HOLDING — ${standing} GENERATOR${standing === 1 ? '' : 'S'} STANDING`, 2.4);
            }
          }
          if (!lossReported && runTime >= FINALE_TIME + 0.05) {
            lossReported = true;
            if (!destroyed) say('CORES SEALED — THE LINE HOLDS', 3.2);
          }
        }
        if (calloutUntil >= 0 && elapsed >= calloutUntil) {
          calloutUntil = -1;
          hud.setCallout('');
        }
        game.update(dt);
        updateVisuals(dt, { scene, camera, elapsed, runTime, running: game.state === 'running', feel: cameraFeel });
      },
      dispose() {
        cameraFeel.dispose();
        game.dispose();
        camera.near = originalNear;
        camera.far = originalFar;
        camera.updateProjectionMatrix();
      },
    };
  },
};
