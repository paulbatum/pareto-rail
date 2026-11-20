import type { Object3D, PerspectiveCamera, Scene } from 'three';
import { Vector3 } from 'three';
import type { EventBus } from '../../events';

// Dev aid (the `debugPilot=auto` selector and `--debug-value auto` in the
// snapshot tools): a simple gunner that sweeps the nearest targets and
// releases full volleys, so the fight, the Breaker's death and the dock can be
// inspected headlessly. It drives the same pointer events a player would.

type Tracked = { id: number; root: Object3D | null; locks: number; inFlight: boolean };

export function createAutopilot(bus: EventBus, scene: Scene, camera: PerspectiveCamera, canvas: HTMLCanvasElement) {
  const targets = new Map<number, Tracked>();
  const projected = new Vector3();
  let lockCount = 0;
  let pointerDown = false;
  let running = false;
  let heldSince = 0;
  let clock = 0;

  const findRoot = (enemyId: number) => {
    let found: Object3D | null = null;
    scene.traverse((object) => {
      if (!found && object.userData.raildRole === 'target' && object.userData.raildEnemyId === enemyId) found = object;
    });
    return found as Object3D | null;
  };

  bus.on('runstart', () => {
    targets.clear();
    lockCount = 0;
    running = true;
  });
  bus.on('runend', () => {
    running = false;
    release();
  });
  bus.on('spawn', ({ enemyId, kind }) => {
    if (kind === 'letter' || kind === 'director') return;
    targets.set(enemyId, { id: enemyId, root: null, locks: 0, inFlight: false });
  });
  bus.on('lock', ({ enemyId, lockCount: count }) => {
    lockCount = count;
    const target = targets.get(enemyId);
    if (target) target.locks += 1;
  });
  bus.on('unlock', ({ enemyId, lockCount: count }) => {
    lockCount = count;
    const target = targets.get(enemyId);
    if (target) target.locks = 0;
  });
  bus.on('fire', ({ enemyId }) => {
    const target = targets.get(enemyId);
    if (target) target.inFlight = true;
  });
  bus.on('hit', ({ enemyId }) => {
    const target = targets.get(enemyId);
    if (target) target.inFlight = false;
  });
  bus.on('kill', ({ enemyId }) => targets.delete(enemyId));
  bus.on('miss', ({ enemyId }) => targets.delete(enemyId));

  function dispatch(type: string, ndcX: number, ndcY: number, buttons: number) {
    const rect = canvas.getBoundingClientRect();
    canvas.dispatchEvent(new PointerEvent(type, {
      clientX: rect.left + ((ndcX + 1) / 2) * rect.width,
      clientY: rect.top + ((1 - ndcY) / 2) * rect.height,
      buttons,
      button: 0,
      pointerId: 1,
      bubbles: true,
    }));
  }

  function release() {
    if (!pointerDown) return;
    dispatch('pointerup', 0, 0, 0);
    pointerDown = false;
  }

  function update(dt: number) {
    clock += dt;
    if (!running) return;
    if (lockCount >= 6 || (lockCount > 0 && clock - heldSince > 0.9)) {
      release();
      return;
    }
    let best: Tracked | null = null;
    let bestX = 0;
    let bestY = 0;
    let bestScore = Infinity;
    for (const target of targets.values()) {
      target.root ??= findRoot(target.id);
      if (!target.root?.parent || target.inFlight) continue;
      projected.copy(target.root.position).project(camera);
      if (projected.z < -1 || projected.z > 1 || Math.abs(projected.x) > 0.96 || Math.abs(projected.y) > 0.96) continue;
      // Finish what is already locked last; take fresh targets first.
      const score = Math.hypot(projected.x, projected.y) + target.locks * 0.8;
      if (score < bestScore) {
        bestScore = score;
        best = target;
        bestX = projected.x;
        bestY = projected.y;
      }
    }
    if (!best) {
      if (lockCount > 0) release();
      return;
    }
    if (!pointerDown) heldSince = clock;
    dispatch(pointerDown ? 'pointermove' : 'pointerdown', bestX, bestY, 1);
    pointerDown = true;
  }

  return { update };
}
