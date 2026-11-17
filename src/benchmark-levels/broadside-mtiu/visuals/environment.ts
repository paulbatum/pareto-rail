import {
  Color, DoubleSide, Group, IcosahedronGeometry, InstancedMesh, MathUtils, Mesh, MeshBasicMaterial, Object3D,
  OctahedronGeometry, PerspectiveCamera, RingGeometry, Scene, SphereGeometry, Vector3,
} from 'three';
import { ships, FLAGSHIP_Z, coreMounts, shieldMounts, defenseMounts } from '../battle-plan';
import type { BattleState } from '../gameplay';
import { markers, music } from '../timing';
import { buildHull } from './hulls';
import { buildNebula } from './nebula';
import { crimson, gold, hot, ice, solid } from './palette';

type Salvo = { at: number; from: Vector3; to: Vector3; color: Color; size: number; duration: number };

function rand(i: number, seed: number) {
  const n = Math.sin(i * 163.44 + seed * 382.79) * 43758.5453;
  return n - Math.floor(n);
}

export function createBattle(scene: Scene, camera: PerspectiveCamera, state: BattleState) {
  const root = new Group();
  const dome = buildNebula();
  scene.add(root, dome);
  const hullMaterial = new MeshBasicMaterial({ vertexColors: true });
  const fleet = ships.map((mark) => buildHull(mark, hullMaterial));
  for (const { root: ship } of fleet) { root.add(ship); ship.updateMatrixWorld(true); }
  const flagship = fleet[3];
  const shell = new Mesh(new SphereGeometry(1, 36, 14), new MeshBasicMaterial({
    color: 0xfb3c70, opacity: 0.072, transparent: true, depthWrite: false, side: DoubleSide, wireframe: true,
  }));
  shell.position.set(0, 0, FLAGSHIP_Z);
  shell.scale.set(82, 45, 338);
  shell.userData.raildIgnoreOcclusion = true;
  root.add(shell);

  const mountGeometry = new OctahedronGeometry(1, 0);
  const mountFrame = solid(0x6f3848);
  const mountSocket = solid(0xde663c);
  const mountCollars = [...defenseMounts, ...shieldMounts, ...coreMounts].map((at, i) => {
    const mount = new Group();
    const foot = new Mesh(mountGeometry, mountFrame);
    const post = new Mesh(mountGeometry, mountSocket);
    const trench = i >= defenseMounts.length + shieldMounts.length;
    foot.scale.set(trench ? 6.7 : 4, trench ? 9 : 5, 4.7);
    foot.position.y = trench ? -10 : i < defenseMounts.length ? 4.5 : -4;
    post.scale.set(1.4, trench ? 6.2 : 3.8, 1.55);
    post.position.y = trench ? -7 : i < defenseMounts.length ? 3 : -2.6;
    mount.add(foot, post);
    mount.position.set(at.x, at.y, at.z);
    root.add(mount);
    return mount;
  });

  const salvos: Salvo[] = [];
  const cyan = new Color(ice).multiplyScalar(1.65);
  const red = new Color(crimson).multiplyScalar(1.55);
  const batterySource = (shipIndex: number, barrel: number) => {
    const ship = fleet[shipIndex];
    const position = ship.battery[barrel % ship.battery.length];
    return ship.root.localToWorld(new Vector3(...position));
  };
  function addSalvo(at: number, source: number, barrel: number, to: Vector3, color: Color, size: number, seconds = 0.7) {
    salvos.push({ at, from: batterySource(source, barrel), to, color, size, duration: seconds });
  }

  // Each bank of the cruiser fires in aft-to-forward order, two parallel barrels per station.
  for (let i = 0; i < 14; i++) {
    const sector = i % 7;
    const time = markers.broadside + 0.25 + i * 0.39;
    const barrel = 6 - sector;
    const source = batterySource(1, barrel);
    const destination = new Vector3(-280, source.y + 15 + i % 3 * 12, source.z - 25 - (i % 2) * 80);
    addSalvo(time, 1, barrel, destination, cyan, 0.75, 0.8);
    addSalvo(time + 0.066, 1, barrel, destination.clone().add(new Vector3(0, 3, 10)), cyan, 0.55, 0.83);
  }

  // The more distant batteries exchange fire across the gap throughout the run.
  const exchanges: Array<[number, number, number, number]> = [
    [0, 4, 0, 5], [5, 4, 2, 12], [4, 5, 2, 12], [4, 0, 0, 8],
    [8, 7, 6, 21], [6, 8, 8, 20], [7, 1, 9, 22], [10, 9, 11, 17], [9, 10, 15, 23],
    [12, 2, 19, 29], [11, 13, 21, 29], [13, 11, 22, 30], [2, 12, 21, 30],
    [13, 14, 26, 31], [16, 15, 28, 39], [15, 16, 33, 45], [17, 13, 33, 46],
    [13, 17, 36, 50], [16, 20, 38, 54], [20, 16, 37, 53],
    [10, 7, 55.8, 60], [13, 17, 56, 60], [16, 20, 56, 60], [12, 9, 56.3, 60],
  ];
  for (const [i, [from, to, start, end]] of exchanges.entries()) {
    const target = ships[to];
    for (let t = start, j = 0; t < end; t += 0.64 + rand(j++, i) * 1.12) {
      const destination = new Vector3(target.x + (rand(j, i * 2) - 0.5) * target.width * 2,
        target.y + (rand(j, i * 2 + 1) - 0.5) * target.height * 2, target.z + (rand(j, i * 2 + 2) - 0.5) * target.length);
      const color = ships[from].side === 'allied' ? cyan : red;
      addSalvo(t + 0.051, from, j * 3 + i, destination, color, 0.36 + rand(j, 5) * 0.26, 0.85);
      if (j % 3 !== 1) addSalvo(t + 0.144, from, j * 3 + i + 2, destination.clone().add(new Vector3(8, 1, -9)), color, 0.44, 0.85);
    }
  }
  for (let i = 0; i < 29; i++) {
    const t = markers.shield - 0.5 + i * music.beats(0.62);
    const z = -2480 - (t - markers.shield) * 55;
    salvos.push({
      at: t, from: new Vector3(44 + rand(i, 7) * 10, i % 2 ? 19 : -15, z - 26),
      to: new Vector3(118 + rand(i, 5) * 65, -55 + rand(i, 6) * 122, z + 80),
      color: red, size: 0.25 + rand(i, 8) * 0.26, duration: 0.41,
    });
  }
  salvos.sort((a, b) => a.at - b.at);

  const beamGeometry = new OctahedronGeometry(1);
  const shots = new InstancedMesh(beamGeometry, solid(0xffffff), 100);
  const sparks = new InstancedMesh(new IcosahedronGeometry(1, 0), solid(0xffffff), 110);
  const motes = new InstancedMesh(new OctahedronGeometry(1), solid(0xffffff), 128);
  const skiffs = new InstancedMesh(new OctahedronGeometry(1), solid(0xffffff), 112);
  for (const mesh of [shots, sparks, motes, skiffs]) {
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.userData.raildIgnoreOcclusion = true;
    root.add(mesh);
  }
  const debris = new InstancedMesh(new OctahedronGeometry(1), solid(0xffffff), 120);
  debris.count = 0;
  debris.frustumCulled = false;
  debris.userData.raildIgnoreOcclusion = true;
  root.add(debris);
  const shock = new Mesh(new RingGeometry(0.965, 1, 72), new MeshBasicMaterial({
    color: gold, transparent: true, opacity: 0, depthWrite: false, side: DoubleSide,
  }));
  shock.position.set(0, 2, FLAGSHIP_Z);
  shock.visible = false;
  root.add(shock);

  const object = new Object3D();
  const axis = new Vector3(0, 1, 0);
  const direction = new Vector3();
  const color = new Color();
  function paint(mesh: InstancedMesh, index: number, tint: Color) {
    object.updateMatrix();
    mesh.setMatrixAt(index, object.matrix);
    mesh.setColorAt(index, tint);
  }
  function flush(mesh: InstancedMesh, count: number) {
    mesh.count = count;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  let salvoIndex = 0;
  let clock = 0;
  let lastTime = 0;
  function update(dt: number) {
    clock += dt;
    const time = state.running || state.time > 0 ? state.time : clock % 3.35;
    const victory = Math.max(0, state.time - state.destroyedAt);
    if (time < lastTime) salvoIndex = 0;
    lastTime = time;
    dome.position.copy(camera.position);

    for (let i = 0; i < fleet.length; i++) {
      const mark = ships[i];
      const ship = fleet[i].root;
      if (mark.role && mark.role !== 'carrier') continue;
      const drift = Math.sin(time * 0.12 + i) - Math.sin(i);
      const breaking = mark.side === 'hostile' ? Math.min(4, victory) : 0;
      ship.position.set(mark.x + drift * 4 + breaking * Math.sign(mark.x) * (7 + i % 5),
        mark.y + drift * 2 - breaking ** 1.5 * (i % 3 + 1), mark.z - breaking ** 2 * (7 + i % 7));
      ship.rotation.y = mark.yaw + drift * 0.008 + breaking * Math.sign(mark.x) * 0.09;
      ship.rotation.z = mark.roll + breaking * 0.046 * (i % 3 - 1);
    }

    shell.visible = time > 34 && !Number.isFinite(state.exposedAt);
    shell.material.opacity = (0.033 + Math.sin(time * 2.5) * 0.012) * (1 - state.shields.size * 0.19);
    for (let i = 0; i < flagship.sections.length; i++) {
      const chunk = flagship.sections[i];
      const sign = i < 3 ? -1 : 1;
      const r = victory === 0 ? 0 : Math.min(4.1, Math.max(0, victory - (i % 3) * 0.18));
      chunk.position.set(sign * r ** 1.7 * (6 + i % 3 * 2), -(i % 3 - 1) * r ** 2 * 2.15, (i % 3 - 1) * r * 8);
      chunk.rotation.set(r * (i % 3 - 1) * 0.047, sign * r * 0.035, sign * r * 0.045);
    }
    mountCollars.forEach((mount, i) => { mount.visible = i < 4 || victory === 0; });

    let beamCount = 0;
    let sparkCount = 0;
    while (salvoIndex < salvos.length && salvos[salvoIndex].at + 1.15 < time) salvoIndex++;
    for (let i = salvoIndex; i < salvos.length && salvos[i].at <= time; i++) {
      const shot = salvos[i];
      const age = time - shot.at;
      direction.subVectors(shot.to, shot.from);
      const length = direction.length();
      direction.normalize();
      object.quaternion.setFromUnitVectors(axis, direction);
      if (age < shot.duration && beamCount < shots.instanceMatrix.count) {
        const f = age / shot.duration;
        object.position.lerpVectors(shot.from, shot.to, f);
        object.scale.set(shot.size, Math.min(length * 0.17, 32) * (0.58 + Math.sin(f * Math.PI) * 0.42), shot.size);
        paint(shots, beamCount++, shot.color);
      }
      if ((age < 0.14 || age > shot.duration) && sparkCount < 28) {
        const f = age < 0.14 ? age / 0.14 : (age - shot.duration) / 0.25;
        if (f >= 1) continue;
        object.position.copy(age < 0.14 ? shot.from : shot.to);
        const radius = shot.size * (2.6 + f * 3.2);
        object.scale.set(radius, radius * 1.9, radius * 0.7);
        paint(sparks, sparkCount++, color.copy(shot.color).multiplyScalar((1 - f) * 1.7));
      }
    }

    shock.visible = victory > 0 && victory < 1.8;
    if (shock.visible) {
      shock.quaternion.copy(camera.quaternion);
      shock.scale.setScalar(28 + victory * 184);
      shock.material.opacity = (1 - victory / 1.8) * 0.66;
    }
    if (victory > 0) {
      for (let i = 0; i < 70; i++) {
        const wait = rand(i, 3) * 1.8;
        const f = victory - wait;
        if (f <= 0) continue;
        const baseZ = FLAGSHIP_Z + (rand(i, 4) - 0.5) * 556;
        const side = rand(i, 7) < 0.5 ? -1 : 1;
        object.position.set(side * (18 + rand(i, 8) * 42 + f * f * 4.1),
          (rand(i, 10) - 0.48) * 46 + f * (rand(i, 6) - 0.35) * 25, baseZ + f * (rand(i, 2) - 0.5) * 57);
        object.rotation.set(f, i + f, f * 2 + i);
        const radius = (5 + rand(i, 9) ** 3 * 22) * Math.min(1.4, f * 6) * Math.max(0.125, 1 - f / 6);
        object.scale.set(radius, radius * 0.57, radius * 0.71);
        paint(sparks, sparkCount++, color.setHex(i % 4 === 0 ? gold : i % 3 === 0 ? crimson : hot)
          .multiplyScalar(0.5 + 2 * Math.exp(-f * 1.2)));
      }
      for (let i = 4; i < ships.length && sparkCount < 110; i++) {
        const ship = fleet[i].root;
        if (ships[i].side !== 'hostile') continue;
        object.position.copy(ship.position);
        object.position.z += Math.sin(victory * 9 + i) * 47;
        object.scale.set(8.8, 4.3, 12.3);
        paint(sparks, sparkCount++, color.setHex(i % 3 === 0 ? gold : hot).multiplyScalar(0.85 + Math.sin(victory * 17 + i) * 0.7));
      }
    }
    let fragmentCount = 0;
    for (let i = 0; i < 120 && victory > 0; i++) {
      const age = victory - rand(i, 412) * 2.1;
      if (age <= 0 || age > 6) continue;
      const z = FLAGSHIP_Z + (rand(i, 413) - 0.5) * 590;
      const side = rand(i, 414) < 0.5 ? -1 : 1;
      const speed = 19 + rand(i, 415) * 52;
      direction.set(side, (rand(i, 417) - 0.4) * 1.6, (rand(i, 418) - 0.51) * 1.4).normalize();
      object.position.set(side * (13 + rand(i, 416) * 37), rand(i, 419) * 25, z).addScaledVector(direction, age * speed);
      object.quaternion.setFromUnitVectors(axis, direction);
      const width = (0.32 + rand(i, 421) * 1.06) * (1 - age / 6);
      object.scale.set(width, 2.3 + speed * 0.17, width * 0.73);
      paint(debris, fragmentCount++, color.setHex(i % 4 === 0 ? gold : hot).multiplyScalar(1.85 - age * 0.22));
    }
    flush(debris, fragmentCount);
    flush(shots, beamCount);
    flush(sparks, sparkCount);

    const dustDensity = (1 - MathUtils.smoothstep(time, 29.5, 31.5) * 0.82) * (1 - MathUtils.smoothstep(time, 54, 58));
    const count = Math.floor(96 * dustDensity);
    object.rotation.set(0, 0, 0);
    for (let i = 0; i < count; i++) {
      const x = (rand(i, 112) - 0.5) * 155;
      const y = (rand(i, 110) - 0.5) * 88;
      const z = 245 - ((-camera.position.z + rand(i, 113) * 360 + time * 9) % 360 + 360) % 360;
      object.position.set(camera.position.x + x, camera.position.y + y, camera.position.z + z - 144);
      object.scale.set(0.058, 0.058, 0.45 + rand(i, 101) * 0.92);
      paint(motes, i, color.setHex(i % 3 === 0 ? 0xab7295 : 0x7887a8).multiplyScalar(0.72));
    }
    flush(motes, count);

    let skiffCount = 0;
    for (let i = 0; i < 112; i++) {
      const carrier = ships[4 + i % (ships.length - 4)];
      const hostile = carrier.side === 'hostile';
      const transit = ((time * (0.073 + 0.017 * (i % 5)) + rand(i, 76)) % 1);
      const swing = carrier.role === 'carrier' ? Math.sin(transit * Math.PI * 0.84) : Math.sin(transit * Math.PI);
      const q = Math.sin(i + transit * 7);
      object.position.set(carrier.x * (1 - 0.78 * swing) + q * (15 + rand(i, 77) * 20)
        + (hostile ? Math.sign(carrier.x) * victory * 41 : 0),
        carrier.y - (carrier.role === 'carrier' ? 7 : 0) + swing * (rand(i, 78) - 0.46) * 133 + q * 12,
        carrier.z + (transit - 0.4) * 284 + (rand(i, 79) - 0.5) * 154);
      if (object.position.distanceToSquared(camera.position) < 1200) continue;
      object.rotation.set(q * 0.45, 0.4 + swing * 0.58 * Math.sign(carrier.x), q * 0.5);
      object.scale.set(0.74, 0.35, 2.7);
      paint(skiffs, skiffCount++, color.setHex(hostile ? hot : ice).multiplyScalar(0.8 + (i % 4) * 0.18));
    }
    flush(skiffs, skiffCount);
  }

  return {
    update,
    dispose() {
      const materials = new Set<MeshBasicMaterial>();
      for (const group of [root, dome]) {
        scene.remove(group);
        group.traverse((object) => {
          if (!(object instanceof Mesh)) return;
          object.geometry.dispose();
          materials.add(object.material as MeshBasicMaterial);
          if (object instanceof InstancedMesh) object.dispose();
        });
      }
      for (const material of materials) material.dispose();
    },
  };
}
