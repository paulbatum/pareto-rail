import {
  Color,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  RingGeometry,
  SphereGeometry,
  Vector3,
  type BufferGeometry,
  type Material,
  type PerspectiveCamera,
  type Scene,
} from 'three';
import { glyphOnCells } from '../../../engine/glyphs';
import type { EventBus } from '../../../events';
import type { Hud } from '../../../ui/hud';
import { clutchSize, course, crown, smooth } from '../gameplay';
import { createAnimal } from './animal';
import { parasite, webLobe } from './parasites';
import { point, tau, Tissue } from './tissue';
import { createWater } from './water';

function petriLetter(char: string) {
  const enamel = new Tissue();
  enamel.pearl(0, 0, 0, 1.03, 1.24, 0.21, 0x124450, 32, 14);
  for (const { x, y } of glyphOnCells(char)) {
    enamel.pearl((x - 2) * 0.247, (3 - y) * 0.247, 0.23, 0.145, 0.147, 0.08, 0xeaffd7, 10, 7);
  }
  for (let i = 0; i < 38; i++) {
    const a = (tau * i) / 38;
    enamel.pearl(
      Math.cos(a) * 1.03,
      Math.sin(a) * 1.22,
      0.04,
      0.053,
      0.069,
      0.06,
      i % 4 === 0 ? 0xffe18c : 0x7fcbb2,
      7,
      4,
    );
  }
  const group = new Group();
  group.add(enamel.mesh());
  return group;
}
function aperture(radius: number, inner: number, color: number, start = 0, arc = tau) {
  return new Mesh(
    new RingGeometry(inner, radius, 48, 1, start, arc),
    new MeshBasicMaterial({ color, side: DoubleSide }),
  );
}

export function createVisuals(scene: Scene, camera: PerspectiveCamera, bus: EventBus, hud: Hud) {
  const templates = new Map<string, Group>();
  const environment = new Group();
  const originalChildren = new Set(scene.children);
  const ocean = createWater(scene, camera);
  const { animal, restore, update: animateAnimal } = createAnimal();
  environment.add(animal);
  const colony = new Group(),
    mother = parasite('parent'),
    webs = [0, 1, 2].map(webLobe);
  mother.name = 'Shielded parent';
  for (const web of webs) web.name = 'Brood web';
  colony.position.copy(crown);
  colony.quaternion.setFromUnitVectors(point(0, 0, 1), course(42).ahead.negate());
  colony.add(mother, ...webs);
  environment.add(colony);
  scene.add(environment);
  let shed: Group | undefined;
  const targets = new Map<number, { kind: string; site: number; clutch: number }>();
  const hatched = new Set<number>();
  const clutchKills = [0, 0, 0],
    webExtent = [1, 1, 1];
  let t = 0,
    runT = 0,
    active = false,
    freed = -1,
    beat = 0,
    kills = 0,
    callUntil = -1;
  const off: Array<() => void> = [];
  const trace = new Tissue();
  for (const sign of [-1, 1])
    trace.cord(
      (u) => point(sign * 0.17 * Math.sin(5 * u), 0.1 * Math.cos(7 * u), -1.55 * u),
      (u) => 0.12 * (1 - 0.95 * u),
      () => 0xadfff2,
      12,
    );
  trace.pearl(0, 0, 0.1, 0.14, 0.14, 0.39, new Color(1.8, 1.65, 0.72));
  const shot = trace.mesh();
  const marker = new Tissue();
  for (let i = 0; i < 6; i++) {
    const a = (tau * i) / 6;
    marker.cord(
      (t) => point(1.67 * Math.cos(a + (t - 0.5) * 0.42), 1.67 * Math.sin(a + (t - 0.5) * 0.42), 0.86),
      () => 0.053,
      () => 0xffe17d,
      8,
    );
  }
  const lock = marker.mesh();
  const scar = aperture(1.46, 1.32, 0xff7089);
  scar.position.z = 1;
  scar.material.depthTest = false;
  const dot = new SphereGeometry(0.048, 8, 6);
  const pip = new MeshBasicMaterial({ color: 0xfff3b2, depthTest: false });
  const reticle = new Group();
  const edge = aperture(0.44, 0.37, 0x07303f),
    ring = aperture(0.395, 0.34, 0xdaffed);
  reticle.add(edge, ring, new Mesh(dot, pip));
  for (let i = 0; i < 6; i++) {
    const tick = aperture(0.56, 0.48, 0xffdf87, (i * tau) / 6 + 0.16, 0.68);
    reticle.add(tick);
  }
  reticle.traverse((o) => {
    if (o instanceof Mesh) {
      o.material.depthTest = false;
      o.material.depthWrite = false;
      o.renderOrder = 15;
    }
  });
  const pendingDenied = new Map<Object3D, number>();
  function createEnemyMesh(kind: string, letter?: string) {
    const key = letter ?? kind;
    let model = templates.get(key);
    if (!model) {
      model = letter ? petriLetter(letter) : parasite(kind);
      // Clones share the baked organ meshes and pigments.
      model.userData = {};
      templates.set(key, model);
    }
    const group = model.clone();
    const collar = lock.clone(),
      redness = scar.clone();
    collar.name = 'collar';
    redness.name = 'denied';
    collar.visible = false;
    redness.visible = false;
    if (letter) {
      collar.scale.setScalar(0.87);
    }
    group.add(collar, redness);
    return group;
  }

  // A bounded pool of coronas, each carrying a spiral of small expelled cells.
  const corona = new Tissue();
  for (let i = 0; i < 19; i++) {
    const a = i * 2.39996,
      r = 0.55 + 0.055 * i;
    corona.pearl(Math.cos(a) * r, Math.sin(a) * r, Math.sin(i) * 0.23, 0.07, 0.12, 0.07, 0xffffff, 6, 4);
  }
  for (let j = 0; j < 3; j++)
    corona.cord(
      (u) => point(Math.cos(j * 2.09 + u * 1.22), Math.sin(j * 2.09 + u * 1.22), 0.04 * Math.sin(5 * u)),
      () => 0.027,
      () => 0xffffff,
      12,
    );
  const base = corona.mesh(0.8);
  const fx = Array.from({ length: 30 }, () => {
    const mesh = new Mesh(base.geometry, base.material.clone());
    mesh.visible = false;
    scene.add(mesh);
    return { mesh, age: 1, life: 0.5, radius: 1 };
  });
  let next = 0;
  function burst(p: Vector3, color: number, life: number, radius: number) {
    const slot = fx[next++ % fx.length];
    slot.mesh.visible = true;
    slot.mesh.position.copy(p);
    slot.mesh.quaternion.copy(camera.quaternion);
    slot.mesh.material.color.setHex(color);
    slot.mesh.material.opacity = 0.85;
    slot.mesh.scale.setScalar(0.2);
    slot.age = 0;
    slot.life = life;
    slot.radius = radius;
  }
  function caption(s: string, seconds: number) {
    hud.setCallout(s);
    callUntil = t + seconds;
  }
  off.push(
    bus.on('runstart', () => {
      active = true;
      runT = 0;
      freed = -1;
      kills = 0;
      targets.clear();
      hatched.clear();
      clutchKills.fill(0);
      webExtent.fill(1);
      mother.visible = true;
      colony.visible = true;
      if (shed) {
        environment.remove(shed);
        shed = undefined;
      }
      for (const w of webs) {
        w.visible = true;
        w.scale.setScalar(1);
      }
    }),
    bus.on('runend', () => {
      active = false;
      hud.setCallout('');
      callUntil = -1;
    }),
    bus.on('beat', ({ isDownbeat }) => {
      beat = isDownbeat ? 1 : 0.55;
    }),
    bus.on('spawn', ({ enemyId, kind, worldPosition }) => {
      const root = scene.children.find((o) => o.userData.raildEnemyId === enemyId);
      const clutch = root?.userData.clutch ?? -1;
      targets.set(enemyId, { kind, site: root?.userData.site ?? -1, clutch });
      if (kind === 'brood' && clutch >= 0 && !hatched.has(clutch)) {
        hatched.add(clutch);
        caption(['Clear the first brood', 'Second brood', 'Final brood'][clutch], 1.35);
      }
      if (kind !== 'letter') burst(worldPosition, 0xdf9df3, 0.42, 1.45);
    }),
    bus.on('lock', (e) => burst(e.worldPosition, 0xffe08e, 0.3, 1.75)),
    bus.on('unlock', (e) => burst(e.worldPosition, 0x6fd6c9, 0.22, 0.8)),
    bus.on('fire', (e) =>
      burst(e.worldPosition, 0xd6ffef, e.volleySize === 6 ? 0.54 : 0.25, e.volleySize === 6 ? 2.4 : 0.8),
    ),
    bus.on('hit', (e) => {
      burst(e.worldPosition, 0xffe0ff, 0.32, 1.45);
      if (!e.lethal && targets.get(e.enemyId)?.kind === 'roe') {
        const target = scene.children.find((o) => o.userData.raildEnemyId === e.enemyId);
        const eggs = target?.getObjectByName('egg-sacs');
        if (eggs) eggs.visible = false;
        burst(e.worldPosition, 0xdf9df3, 0.58, 2.1);
      }
    }),
    bus.on('kill', (e) => {
      const target = targets.get(e.enemyId);
      targets.delete(e.enemyId);
      if (e.letter) return;
      kills++;
      if (target && target.site >= 0) restore(target.site, t);
      burst(e.worldPosition, 0xd3ff9a, 0.84, target?.kind === 'parent' ? 9 : 3.3);
      if (target && target.clutch >= 0) clutchKills[target.clutch]++;
    }),
    bus.on('miss', (e) => {
      if (targets.get(e.enemyId)?.kind === 'parent') mother.visible = true;
      targets.delete(e.enemyId);
      burst(e.worldPosition, 0x955292, 0.32, 1.0);
    }),
    bus.on('bossphase', ({ phase }) => {
      if (phase === 'exposed') {
        mother.visible = false;
        caption('Parent exposed', 1.9);
      }
      if (phase === 'destroyed') {
        colony.visible = false;
        freed = t;
        caption('Host released', 2.2);
        shed = mother.clone();
        shed.userData = {};
        shed.visible = true;
        shed.position.copy(crown);
        shed.quaternion.copy(colony.quaternion);
        environment.add(shed);
      }
    }),
  );
  return {
    factories: {
      createEnemyMesh,
      setEnemyLocked(mesh: Object3D, locked: boolean) {
        const collar = mesh.getObjectByName('collar');
        if (collar) collar.visible = locked;
      },
      setEnemyDenied(mesh: Object3D) {
        const red = mesh.getObjectByName('denied');
        if (red) red.visible = true;
        pendingDenied.set(mesh, t + 0.42);
      },
      createProjectileMesh: () => shot.clone(),
      createReticle: () => reticle,
      setReticleActive(r: Object3D, a: boolean, n: number) {
        r.scale.setScalar(a ? 0.94 : 1);
        ring.material.color.setHex(a ? 0xffe593 : 0xdaffed);
        for (let i = 0; i < 6; i++) r.children[3 + i].visible = i < n;
      },
    },
    update(dt: number) {
      t += dt;
      if (active) runT += dt;
      beat = Math.max(0, beat - dt * 2.6);
      const free = freed < 0 ? 0 : smooth((t - freed) / 5);
      ocean(t, free);
      animateAnimal(t, freed >= 0 ? 1 : Math.min(1, kills / 50), free, beat, active ? runT : t);
      if (shed && freed >= 0) {
        const age = t - freed;
        shed.position.copy(crown).add(point(-age * 2, age * 2.5, age * 3));
        shed.rotation.z += dt * 1.1;
        shed.scale.setScalar(2.85 * Math.max(0.01, 1 - age / 2));
        shed.visible = age < 2;
      }
      for (let i = 0; i < 3; i++) {
        const end = clutchKills[i] >= clutchSize[i] ? 0 : 1;
        webExtent[i] += (end - webExtent[i]) * Math.min(1, dt * 5);
        webs[i].scale.setScalar(webExtent[i] * (1 + 0.018 * Math.sin(t * 3 + i)));
        webs[i].visible = webExtent[i] > 0.025;
      }
      for (const e of fx) {
        if (!e.mesh.visible) continue;
        e.age += dt;
        const p = e.age / e.life;
        e.mesh.visible = p < 1;
        e.mesh.scale.setScalar(0.2 + smooth(p) * e.radius);
        e.mesh.rotateZ(dt * 0.72);
        e.mesh.material.opacity = Math.max(0, 1 - p);
      }
      for (const [mesh, end] of pendingDenied)
        if (t >= end) {
          mesh.getObjectByName('denied')!.visible = false;
          pendingDenied.delete(mesh);
        }
      for (const obj of scene.children)
        if (obj.userData.stroke !== undefined && obj.children[1])
          obj.children[1].scale.x = 0.86 + 0.25 * obj.userData.stroke;
      if (callUntil > 0 && t >= callUntil) {
        hud.setCallout('');
        callUntil = -1;
      }
    },
    dispose() {
      for (const remove of off) remove();
      const geometries = new Set<BufferGeometry>(),
        materials = new Set<Material>();
      const collect = (o: Object3D) =>
        o.traverse((part) => {
          if ('geometry' in part) geometries.add(part.geometry as BufferGeometry);
          if ('material' in part) {
            const m = part.material as Material | Material[];
            for (const mat of Array.isArray(m) ? m : [m]) materials.add(mat);
          }
        });
      for (const obj of [...scene.children])
        if (!originalChildren.has(obj)) {
          collect(obj);
          scene.remove(obj);
        }
      for (const model of [...templates.values(), reticle, lock, scar, shot, base]) collect(model);
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      scene.fog = null;
    },
  };
}
