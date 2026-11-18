import { Quaternion, Vector3, type Object3D, type PerspectiveCamera, type Scene } from 'three';
import { createPendingVisualRecords } from '../../../engine/visual-kit';
import type { EventBus } from '../../../events';
import { CROWN } from '../animal';
import { pullbackStart, type ReefState } from '../gameplay';
import { MARKERS } from '../timing';
import { createEffects } from './effects';
import { createModels } from './models';
import { palette } from './palette';
import { createReef } from './reef';

export function createVisuals(bus: EventBus, scene: Scene, camera: PerspectiveCamera) {
  const reef = createReef(scene);
  const models = createModels();
  const effects = createEffects(scene, camera);
  const anchoredParent = models.target('parent').group;
  anchoredParent.position.copy(CROWN);
  anchoredParent.visible = false;
  anchoredParent.rotation.y = -0.18;
  scene.add(anchoredParent);
  const reticle = models.reticle();
  const records = createPendingVisualRecords({ createRecord: (target: ReturnType<typeof models.target>) => target });
  const targets = new WeakMap<Object3D, ReturnType<typeof models.target>>();
  const rotation = new Quaternion();
  const flashPosition = new Vector3();
  let denial = 0;
  let running = false;

  const subscriptions = [
    bus.on('runstart', () => { records.clear(); effects.clear(); denial = 0; running = true; }),
    bus.on('spawn', ({ enemyId, worldPosition, kind }) => {
      records.claim(enemyId);
      if (kind !== 'letter') effects.bloom(worldPosition, {
        color: palette.violet, radius: kind === 'parent' ? 3.8 : 1.04, count: 5, speed: 0.8, life: 0.48, inward: true,
      });
    }),
    bus.on('lock', ({ worldPosition, lockCount, letter }) => {
      effects.bloom(worldPosition, { color: palette.lamp, radius: letter ? 0.78 : 0.96, count: lockCount >= 6 ? 8 : 0, speed: 1.2, life: 0.21, inward: true });
    }),
    bus.on('unlock', ({ worldPosition, letter }) => {
      effects.bloom(worldPosition, { color: palette.rib, radius: letter ? 0.64 : 0.82, count: 0, speed: 0, life: 0.19 });
    }),
    bus.on('fire', ({ worldPosition, targetPosition, volleySize, indexInVolley }) => {
      flashPosition.copy(worldPosition).lerp(targetPosition, 0.11);
      const full = volleySize === 6 && indexInVolley === 0;
      effects.bloom(flashPosition, { color: palette.lamp, radius: full ? 1.1 : 0.34, count: full ? 9 : 3, speed: 0.9, life: 0.22 });
    }),
    bus.on('hit', ({ enemyId, worldPosition, lethal }) => {
      if (lethal) return;
      const parent = records.get(enemyId)?.kind === 'parent';
      effects.bloom(worldPosition, { color: palette.eye, radius: parent ? 2.0 : 0.94, count: parent ? 9 : 4, speed: 1.35, life: 0.32 });
    }),
    bus.on('stage', ({ worldPosition }) => {
      effects.bloom(worldPosition, { color: palette.violet, radius: 3.4, count: 18, speed: 4.8, life: 0.79 });
    }),
    bus.on('kill', ({ enemyId, worldPosition, letter }) => {
      const parent = records.get(enemyId)?.kind === 'parent';
      records.delete(enemyId);
      effects.bloom(worldPosition, { color: palette.pollen, radius: parent ? 6.5 : letter ? 0.65 : 1.1, count: parent ? 38 : 10, speed: parent ? 14 : 2.15, life: parent ? 1.8 : 0.66 });
      if (!letter) effects.bloom(worldPosition, { color: palette.mint, radius: parent ? 9 : 0.73, count: 0, speed: 0, life: parent ? 2.0 : 0.45 });
    }),
    bus.on('miss', ({ enemyId, worldPosition }) => {
      records.delete(enemyId);
      effects.bloom(worldPosition, { color: palette.bruise, radius: 0.8, count: 4, speed: 1, life: 0.48, inward: true });
    }),
    bus.on('reject', () => { denial = 0.46; }),
    bus.on('bossphase', ({ phase }) => {
      if (phase === 'summoned') {
        effects.bloom(CROWN, { color: palette.violet, radius: 4.25, count: 12, speed: 1.5, life: 0.84, inward: true });
      }
      if (phase === 'exposed') effects.bloom(CROWN, { color: palette.sun, radius: 5.1, count: 16, speed: 3.3, life: 0.96, inward: true });
    }),
    bus.on('runend', () => { records.clear(); running = false; }),
  ];

  return {
    factories: {
      createEnemyMesh(kind: string, letter?: string) {
        const model = records.enqueue(models.target(kind, letter));
        targets.set(model.group, model);
        return model.group;
      },
      setEnemyLocked(mesh: Object3D, locked: boolean, lockCount?: number) {
        const model = targets.get(mesh);
        if (!model) return;
        model.locked = locked;
        model.locks = locked ? lockCount ?? 1 : 0;
      },
      setEnemyDenied(mesh: Object3D) {
        const model = targets.get(mesh);
        if (model) model.denied = 0.49;
      },
      createProjectileMesh: models.projectile,
      createReticle: () => reticle.group,
      setReticleActive(mesh: Object3D, active: boolean, lockCount: number) {
        mesh.scale.setScalar(active ? 1.18 : 1);
        reticle.main.material = denial > 0 ? models.ringDenied : models.ringGold;
        reticle.main.rotation.z = lockCount * 0.18;
        reticle.ticks.forEach((tick, index) => { tick.visible = index < lockCount; });
      },
    },
    update(dt: number, state: ReefState) {
      reef.update(dt, state);
      reticle.group.visible = !running || state.freedAt < 0 || state.time < pullbackStart(state.freedAt);
      anchoredParent.visible = state.time >= MARKERS.crown && state.freedAt < 0
        && (state.exposedAt < 0 || state.time > MARKERS.release);
      anchoredParent.scale.setScalar(1 + Math.sin(state.time * 5) * 0.033 + state.beat * 0.022);
      effects.update(dt);
      denial = Math.max(0, denial - dt);
      for (const model of records.values()) {
        const { group, sight, marks, kind, ornament, letter } = model;
        model.denied = Math.max(0, model.denied - dt);
        const exposed = kind === 'parent' && group.userData.exposed;
        sight.visible = model.locked || model.denied > 0 || exposed;
        if (sight.visible) {
          sight.quaternion.copy(rotation.copy(group.quaternion).invert()).multiply(camera.quaternion);
          sight.rotation.z += model.denied > 0 ? Math.sin(model.denied * 45) * 0.23 : 0;
          const radius = kind === 'parent' ? 2.61 : letter ? 1.17 : kind === 'ray' ? 1.52 : 1.22;
          sight.scale.setScalar(radius * (1 + model.locks * 0.036 + model.denied * 0.42));
          for (const mark of marks) mark.material = model.denied > 0 ? models.ringDenied : models.ringGold;
        }
        if (kind === 'ray') {
          const flap = Math.sin(group.userData.gait ?? 0) * 0.51;
          ornament.forEach((wing, index) => { wing.rotation.y = (index === 0 ? 1 : -1) * flap; });
        }
        if (kind === 'parent') {
          const spread = group.userData.molt ?? 0;
          ornament.forEach((plate, index) => {
            const angle = index * Math.PI / 4;
            const radius = 1.33 + spread * 0.22 + (exposed ? 0.23 : 0);
            plate.position.set(Math.cos(angle) * radius, Math.sin(angle) * radius, 0.76 - spread * 0.075);
            plate.scale.y = 1.31 - spread * 0.10;
          });
        }
      }
    },
    dispose() {
      subscriptions.forEach(unsubscribe => unsubscribe());
      reef.dispose();
      effects.dispose();
      anchoredParent.removeFromParent();
      models.dispose();
      records.clear();
    },
  };
}
