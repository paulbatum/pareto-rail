import {
  BoxGeometry,
  BufferGeometry,
  Color,
  Material,
  DirectionalLight,
  Group,
  HemisphereLight,
  InstancedMesh,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PlaneGeometry,
  Scene,
  Vector3,
} from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import { color, length, mx_fractal_noise_float, smoothstep, uniform, uv, vec3 } from 'three/tsl';
import type { EventBus } from '../../../events';
import { TRACK, RAIL_LENGTH, SIGHT_PITCH, SIGHT_YAW, type CarStatus } from '../gameplay';
import { buildTether, buildCar, buildStation, buildLaunchStructures } from './installation';
import { Assembly } from './fabrication';
import { targetModel, sightModel, type Livery } from './models';
import { makeSky } from './sky';

const paint: Livery = {
  white: 0xe4e2d7,
  grey: 0x9aa7aa,
  dark: 0x20292e,
  joint: 0x47545b,
  orange: 0xf46d22,
  foil: 0xbda98b,
  lamp: 0xffcf78,
  solar: 0x2e435c,
};

function seeded(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
function clamps(radius: number) {
  const a = new Assembly();
  for (const s of [-1, 1])
    for (const t of [-1, 1]) {
      a.box([s * radius, t * radius, 0], [0.12, radius * 0.53, 0.08], paint.dark);
      a.box([s * radius, t * radius, 0.08], [0.07, radius * 0.52, 0.05], paint.lamp);
      a.box([s * radius * 0.88, t * radius * 1.23, 0], [radius * 0.31, 0.13, 0.08], paint.orange);
    }
  return a.mesh(true);
}
export function createSkyhookVisuals(scene: Scene, bus: EventBus, car: CarStatus) {
  const world = new Group();
  world.quaternion.copy(TRACK);
  scene.add(world);
  const sky = makeSky();
  world.add(sky.mesh);
  sky.mesh.scale.setScalar(175);
  sky.mesh.rotation.order = 'YXZ';
  sky.mesh.rotation.y = SIGHT_YAW;
  sky.mesh.rotation.x = SIGHT_PITCH;
  const skyOffset = new Vector3(0, 0, -175).applyQuaternion(sky.mesh.quaternion);
  const sun = new DirectionalLight(0xffeed5, 2.25);
  sun.position.set(28, 38, 34).applyQuaternion(TRACK);
  const fill = new HemisphereLight(0xd6e6ed, 0xabbac7, 1.8);
  scene.add(sun, fill);
  const tether = buildTether(paint),
    carMesh = buildCar(paint),
    station = buildStation(paint);
  const gantry = buildLaunchStructures(paint);
  gantry.name = 'Launch gantry';
  world.add(tether, carMesh.group, station.group, gantry);
  const rand = seeded(7219),
    temp = new Object3D();
  const dust = new InstancedMesh(
    new BoxGeometry(1, 1, 1),
    new MeshBasicMaterial({ color: 0xcad6d9, transparent: true, opacity: 0.55, depthWrite: false }),
    95,
  );
  dust.frustumCulled = false;
  world.add(dust);
  const flecks = Array.from({ length: dust.count }, () => ({
    x: (rand() - 0.5) * 120,
    y: (rand() - 0.5) * 74,
    phase: rand() * 128,
    k: rand(),
  }));
  // Ragged wisps travel beside the carriage, separate from the distant deck.
  const fogOpacity = uniform(0.6);
  const fogMat = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  const coord = uv().sub(0.5);
  const mist = mx_fractal_noise_float(vec3(uv().mul(4.7), 4), 4, 2, 0.48);
  fogMat.colorNode = color(0xcad6db).mul(mist.mul(0.24).add(0.9));
  fogMat.opacityNode = smoothstep(0.49, 0.13, length(coord).add(mist.mul(0.23))).mul(fogOpacity);
  const wisp = new PlaneGeometry(1, 1);
  const wisps = Array.from({ length: 20 }, (_, i) => {
    const m = new Mesh(wisp, fogMat);
    m.position.set((i % 2 ? 1 : -1) * (16 + rand() * 49), (rand() - 0.62) * 48, -rand() * 285);
    m.scale.set(26 + rand() * 49, 7 + rand() * 16, 1);
    m.rotation.z = (rand() - 0.5) * 0.55;
    m.userData.start = m.position.z;
    m.renderOrder = -3;
    world.add(m);
    return m;
  });
  const templates = new Map<string, Group>();
  const records = new Map<number, Object3D>();
  let next: Object3D | undefined,
    now = 0,
    runTime = 0,
    doorStart = Infinity;
  const tracer = new Assembly();
  tracer.drum([0, 0, 0], 0.11, 0.93, paint.orange);
  tracer.drum([0, 0, 0.51], 0.072, 0.24, paint.lamp);
  const dart = tracer.mesh(true);
  // Persistent batched swarf. Kills throw bent strips of cladding and hot
  // chips in ballistic arcs; lock and fire use the same metal at smaller scale.
  const debris = new InstancedMesh(new BoxGeometry(), new MeshBasicMaterial(), 192);
  debris.frustumCulled = false;
  scene.add(debris);
  const fragments = Array.from({ length: debris.count }, () => ({
    pos: new Vector3(),
    v: new Vector3(),
    life: 0,
    total: 1,
    size: 0.1,
    angle: 0,
  }));
  let cursor = 0;
  const hidden = new Object3D();
  hidden.scale.setScalar(0);
  hidden.updateMatrix();
  for (let i = 0; i < debris.count; i++) debris.setMatrixAt(i, hidden.matrix);
  const shades = [paint.white, paint.orange, paint.foil, paint.dark].map((c) => new Color(c));
  function scatter(pos: Vector3, count: number, speed: number, scale: number) {
    for (let i = 0; i < count; i++) {
      const j = cursor++ % fragments.length,
        f = fragments[j];
      f.pos.copy(pos);
      f.v
        .set(rand() - 0.5, rand() - 0.48, rand() - 0.33)
        .multiplyScalar(speed)
        .applyQuaternion(TRACK);
      f.life = f.total = 0.28 + rand() * 0.56;
      f.angle = rand() * 7;
      f.size = scale * (0.55 + rand());
      debris.setColorAt(j, shades[i % 4]);
    }
    if (debris.instanceColor) debris.instanceColor.needsUpdate = true;
  }
  // On a structural kill, let the actual sail/boom carry on past its pivot.
  // Sharing its geometry also preserves the paint and the final strike pose.
  const wreckage: { part: Object3D; velocity: Vector3; life: number; spin: number }[] = [];
  function castOff(m: Object3D, large: boolean) {
    m.updateMatrixWorld(true);
    const pieces = m.children.filter((o) =>
      large ? o.name.startsWith('hoist') || o.name.startsWith('bogie') : o.name.startsWith('sail'),
    );
    for (const piece of pieces) {
      const part = piece.clone();
      piece.matrixWorld.decompose(part.position, part.quaternion, part.scale);
      const velocity = new Vector3(
        (piece.name.includes('-1') ? -1 : 1) * (large ? 8 : 3),
        rand() * 6 - 2,
        large ? 4 : 1,
      ).applyQuaternion(TRACK);
      scene.add(part);
      wreckage.push({ part, velocity, life: large ? 2.1 : 0.65, spin: (rand() - 0.5) * 6 });
    }
  }
  const off = [
    bus.on('spawn', (e) => {
      if (next) {
        records.set(e.enemyId, next);
        next.userData.born = now;
      }
      scatter(e.worldPosition, 4, 3, 0.085);
    }),
    bus.on('lock', (e) => {
      scatter(e.worldPosition, 3, 3, 0.07);
    }),
    bus.on('unlock', (e) => {
      scatter(e.worldPosition, 2, 1, 0.06);
    }),
    bus.on('fire', (e) => {
      scatter(e.worldPosition, e.volleySize === 6 ? 9 : 3, 7, 0.1);
    }),
    bus.on('hit', (e) => {
      scatter(e.worldPosition, e.lethal ? 7 : 12, 9, 0.16);
    }),
    bus.on('stage', (e) => {
      scatter(e.worldPosition, 23, 18, 0.32);
    }),
    bus.on('kill', (e) => {
      const boss = records.get(e.enemyId)?.userData.raildEnemyKind === 'derrick';
      const model = records.get(e.enemyId);
      if (model) castOff(model, boss);
      scatter(e.worldPosition, boss ? 86 : 19, boss ? 32 : 12, boss ? 0.69 : 0.25);
      records.delete(e.enemyId);
    }),
    bus.on('miss', (e) => {
      scatter(e.worldPosition, 7, 5, 0.13);
      records.delete(e.enemyId);
    }),
    bus.on('runstart', () => {
      records.clear();
      doorStart = Infinity;
      runTime = 0;
    }),
    bus.on('bossphase', (e) => {
      if (e.phase === 'destroyed') doorStart = runTime;
    }),
  ];
  const reticle = sightModel(paint);
  const factories = {
    createEnemyMesh(kind: string, letter?: string) {
      const key = letter ?? kind;
      if (!templates.has(key)) {
        const model = targetModel(kind, paint, letter);
        const clamp = clamps(
          kind === 'derrick' ? 3.2 : kind === 'petrel' ? 1.59 : kind === 'letter' ? 1.05 : 1.42,
        );
        clamp.position.z = kind === 'derrick' ? 3.17 : kind === 'letter' ? 0.15 : 1.31;
        clamp.name = 'clamp';
        clamp.visible = false;
        model.add(clamp);
        templates.set(key, model);
      }
      next = templates.get(key)!.clone();
      return next;
    },
    setEnemyLocked(mesh: Object3D, locked: boolean) {
      mesh.userData.lock = locked;
      mesh.getObjectByName('clamp')!.visible = locked;
    },
    setEnemyDenied(mesh: Object3D) {
      mesh.userData.denied = now + 0.48;
    },
    createProjectileMesh: () => dart.clone(),
    createReticle: () => reticle,
    setReticleActive(mesh: Object3D, active: boolean, count: number) {
      mesh.scale.setScalar(active ? 0.84 : 1);
      for (let i = 0; i < 6; i++) mesh.children[i + 1].visible = i < count;
    },
  };
  function update(dt: number, elapsed: number, time: number, progress: number) {
    now = elapsed;
    runTime = time;
    const z = -progress * RAIL_LENGTH;
    sky.age.value = time;
    sky.wind.value = elapsed;
    sky.mesh.position.copy(skyOffset);
    sky.mesh.position.z += z;
    carMesh.group.position.z = z;
    let incoming = false;
    for (const target of records.values()) incoming ||= target.userData.closingOnCar;
    carMesh.shoes.forEach((shoe, i) => {
      const danger = incoming && i === car.shoes - 1 && Math.sin(time * 12) > 0;
      shoe.material.color.setHex(i >= car.shoes ? 0x821e0c : danger ? paint.orange : paint.lamp);
    });
    station.open((time - doorStart) / 2.7);
    const high = MathUtils.smoothstep(time, 14, 37);
    sun.intensity = 1.65 + high * 1.25;
    fill.intensity = 1.95 - high * 0.85;
    fogOpacity.value = (1 - MathUtils.smoothstep(time, 12.5, 23)) * 0.65;
    for (const m of wisps) {
      m.visible = time < 23;
      m.position.z = z + 8 - MathUtils.euclideanModulo(-m.userData.start + z - elapsed * 2.8, 285);
    }
    dust.visible = time < 58.7;
    for (let i = 0; i < flecks.length; i++) {
      const f = flecks[i];
      const zz = 8 - MathUtils.euclideanModulo(f.phase + z - elapsed * (1 - high) * 4, 128);
      temp.position.set(f.x + Math.sin(elapsed * 0.31 + f.k) * 0.82, f.y, z + zz);
      temp.rotation.set(high * f.k * elapsed, high * f.k, 0.13);
      temp.scale.set(0.019 + high * f.k * 0.11, 0.025 + high * f.k * 0.12, (1 - high) * (1.3 + f.k * 2.5) + 0.18);
      temp.updateMatrix();
      dust.setMatrixAt(i, temp.matrix);
    }
    dust.instanceMatrix.needsUpdate = true;
    for (const mesh of records.values()) {
      const age = mesh.userData.stroke ?? 0,
        stage = mesh.userData.damageStage ?? 0;
      const denied = mesh.userData.denied > now;
      const bracket = mesh.getObjectByName('clamp')!;
      bracket.visible = denied || !!mesh.userData.lock;
      bracket.rotation.z = denied ? Math.sin((mesh.userData.denied - now) * 32) * 0.22 : 0;
      const arrival = Math.min(1, (now - (mesh.userData.born ?? now) + 0.06) * 5.5);
      mesh.scale.setScalar((0.78 + 0.22 * arrival) * (denied ? 1 + 0.035 * Math.sin(now * 51) : 1));
      for (const part of mesh.children) {
        if (part.name.startsWith('sail'))
          part.rotation.z = (part.name.endsWith('-1') ? -1 : 1) * (0.14 * Math.sin(age * 4.3) + 0.065);
        if (part.name.startsWith('bogie')) {
          const rear = part.name.endsWith(':1'),
            sign = part.name.includes('-1') ? -1 : 1;
          const phase = age * 3.45 + (rear ? Math.PI : 0) + sign * 0.35;
          part.position.z = (rear ? -4 : 0) + Math.sin(phase) * 1.3;
          part.rotation.y = Math.cos(phase) * sign * 0.13;
        }
        if (part.name.startsWith('hoist')) part.rotation.z = Math.sin(age * 3.45) * 0.065;
        if (part.name.startsWith('shield')) {
          const idx = Number(part.name.slice(-1));
          part.visible = idx >= stage;
          const gap = mesh.userData.armored ? -0.35 : 0.29;
          part.position.set(-Math.sin(part.rotation.z) * gap, Math.cos(part.rotation.z) * gap, 0);
        }
      }
    }
    for (let i = 0; i < fragments.length; i++) {
      const f = fragments[i];
      if (f.life <= 0) continue;
      f.life -= dt;
      if (f.life <= 0) {
        debris.setMatrixAt(i, hidden.matrix);
        continue;
      }
      f.pos.addScaledVector(f.v, dt);
      f.v.y -= dt * 4;
      temp.position.copy(f.pos);
      temp.rotation.set(f.angle + f.life * 6, f.angle, f.life * 8);
      const s = f.size * Math.min(1, f.life * 5);
      temp.scale.set(s * 0.72, s * 0.35, s * 2.3);
      temp.updateMatrix();
      debris.setMatrixAt(i, temp.matrix);
    }
    for (let i = wreckage.length - 1; i >= 0; i--) {
      const f = wreckage[i];
      f.life -= dt;
      if (f.life <= 0) {
        scene.remove(f.part);
        wreckage.splice(i, 1);
        continue;
      }
      f.part.position.addScaledVector(f.velocity, dt);
      f.part.rotateX(f.spin * dt);
      f.part.rotateZ(0.63 * f.spin * dt);
      if (f.life < 0.19) f.part.scale.setScalar(f.life / 0.19);
    }
    debris.instanceMatrix.needsUpdate = true;
  }
  return {
    factories,
    update,
    dispose() {
      off.forEach((stop) => stop());
      wreckage.forEach((f) => scene.remove(f.part));
      scene.remove(world, sun, fill, debris);
      const geometries = new Set<BufferGeometry>(),
        materials = new Set<Material>();
      for (const root of [world, debris, dart, reticle, ...templates.values()])
        root.traverse((o) => {
          if (o instanceof Mesh) {
            geometries.add(o.geometry);
            for (const m of [o.material].flat()) materials.add(m);
          }
        });
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      templates.clear();
      records.clear();
    },
  };
}
