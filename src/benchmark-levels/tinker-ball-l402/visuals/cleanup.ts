import { BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Float32BufferAttribute, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, PlaneGeometry, Quaternion, RingGeometry, Scene, SphereGeometry, Vector3 } from 'three';
import type { EventBus } from '../../../events';
import { duration, pathPoint, rollPoint, sizeAt, track } from '../gameplay';
import { amber, brass, cream, enamel, ink, mint, paints, red, supply, teal, type Supply } from './craft';
import { recoverDenied } from './index';

function marble() {
  const g = new SphereGeometry(1, 56, 40).toNonIndexed();
  const pos = g.attributes.position;
  const rgb = [];
  const glass = [new Color(0x176c70), new Color(0x51c0b0), new Color(0xe29948), new Color(0xe35a43), new Color(0xffdb9f)];
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const vein = Math.sin(Math.atan2(z, x) * 3 + 3.5 * y + .74 * Math.sin(4 * y));
    const color = vein > .68 ? glass[4] : vein > .36 ? glass[3] : vein > .26 ? glass[2] : vein < -.52 ? glass[0] : glass[1];
    rgb.push(color.r, color.g, color.b);
  }
  g.setAttribute('color', new Float32BufferAttribute(rgb, 3));
  return new Mesh(g, new MeshStandardMaterial({ vertexColors: true, roughness: .19, metalness: .16 }));
}

type Loose = {
  mesh: Object3D;
  geometry: BufferGeometry;
  start: Vector3;
  end: Vector3;
  initial: Vector3;
  rotation: Quaternion;
  toss: number;
  span: number;
  catchTime: number;
  held: boolean;
  caughtRadius: number;
  fixed: Matrix4;
  seed: number;
  fan: Vector3;
  size: number;
};
const spinAxis = new Vector3(1, 0, 0), worldUp = new Vector3(0, 1, 0);
export function cleanupCrew(scene: Scene, bus: EventBus, shadowMaterial: MeshBasicMaterial) {
  const group = new Group();
  scene.add(group);
  const ball = marble();
  ball.name = "striped marble";
  group.add(ball);
  const shadow = new Mesh(new PlaneGeometry(), shadowMaterial);
  shadow.rotation.x = -Math.PI / 2;
  group.add(shadow);
  // Supply instances keep their identity through three spaces: creature, tabletop and rolling shell.
  const pockets = new Map<BufferGeometry, InstancedMesh>();
  let pieces: Loose[] = [];
  let harvested = 0, clock = 0, serial = 0, heart = -1, cracked = false, clearedAt = Infinity;
  const targets = new Map<number, Object3D>();
  let lastPoint = rollPoint(0);
  const spill = new Group(), puddleGeometry = new SphereGeometry(1, 32, 10), tar = new MeshStandardMaterial({ color: ink, roughness: .21, metalness: .16 });
  group.add(spill);
  const spillOrigin = pathPoint(57.3);
  spill.position.copy(spillOrigin);
  for (let i = 0; i < 15; i++) {
    const a = i * 2.39996;
    const lobe = new Mesh(puddleGeometry, tar);
    lobe.position.set(Math.sin(a) * 10, .04, Math.cos(a) * 6);
    lobe.scale.set(5.4 + i % 4, .21, 3.7 + i % 3);
    spill.add(lobe);
  }
  const shine = new MeshBasicMaterial({ color: 0x8b7a8b });
  for (let i = 0; i < 3; i++) {
    const ring = new Mesh(new RingGeometry(1, 1.018, 80, 1, .28 + i, 3.8), shine);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = .28 + i * .006;
    ring.scale.set(4 + i * 3, 2 + i * 2, 1);
    spill.add(ring);
  }
  // A pair of flat, wet ribbons feeds the wandering shell from the stationary
  // spill. Long bends make the connection readable even across the table.
  const feeder = new BufferGeometry(), vertices = new Float32Array(2 * 33 * 2 * 3), indices: number[] = [], colors: number[] = [];
  for (let strip = 0; strip < 2; strip++)for (let i = 0; i <= 32; i++) {
    const n = strip * 66 + i * 2;
    colors.push(.045, .038, .055, .016, .017, .025);
    if (i < 32) indices.push(n, n + 2, n + 1, n + 1, n + 2, n + 3);
  }
  feeder.setAttribute('position', new Float32BufferAttribute(vertices, 3).setUsage(DynamicDrawUsage));
  feeder.setAttribute('color', new Float32BufferAttribute(colors, 3));
  feeder.setIndex(indices);
  const strands = new Mesh(feeder, new MeshBasicMaterial({ vertexColors: true, side: DoubleSide }));
  strands.frustumCulled = false;
  strands.visible = false;
  group.add(strands);
  let rolledThrough = false;
  const contacts = new InstancedMesh(new PlaneGeometry(1, 1), shadowMaterial, 160);
  contacts.frustumCulled = false;
  contacts.count = 0;
  group.add(contacts);
  const ripples = new InstancedMesh(new RingGeometry(.88, 1, 32), new MeshBasicMaterial({ color: cream, transparent: true, opacity: .85, depthWrite: false }), 32);
  ripples.frustumCulled = false;
  group.add(ripples);
  ripples.count = 0;
  const stamps: {
    pos: Vector3;
    age: number;
    r: number;
    floor: boolean;
    color: number;
  }[] = [];
  function stamp(pos: Vector3, r: number, color: number, floor = false) {
    if (stamps.length >= 32) stamps.shift();
    stamps.push({ pos: pos.clone(), age: 0, r, floor, color });
  }
  const turns: { start: number; end: number; swing: number; }[] = [];
  let reservedUntil = 0;
  function guidedPoint(t: number) {
    const point = rollPoint(t), turn = turns.find(v => v.start < t && t < v.end);
    if (turn) {
      const phase = (t - turn.start) / (turn.end - turn.start);
      point.addScaledVector(track(t).right, turn.swing * Math.sin(Math.PI * phase) ** 2);
    }
    return point;
  }
  function addPiece(geometry: BufferGeometry, start: Vector3, initial: Vector3, rotation: Quaternion, toss: number, catchAt: number, loft: boolean) {
    let batch = pockets.get(geometry);
    if (!batch) {
      batch = new InstancedMesh(geometry, enamel, 160);
      batch.name = `rescued ${geometry.name}`;
      batch.instanceMatrix.setUsage(DynamicDrawUsage);
      batch.count = 0;
      batch.frustumCulled = false;
      pockets.set(geometry, batch);
      group.add(batch);
    }
    const seed = ++serial * 2.399963;
    const end = guidedPoint(catchAt).addScaledVector(track(catchAt).right, Math.sin(seed) * sizeAt(catchAt) * .65);
    end.y = Math.max(.08, Math.min(initial.x, initial.y, initial.z) * .32);
    pieces.push({
      mesh: new Object3D(),
      geometry,
      start: loft ? start : end.clone(),
      end,
      initial,
      rotation,
      toss,
      span: loft ? .55 + .18 * Math.abs(Math.sin(seed)) : 0,
      catchTime: catchAt,
      held: false,
      caughtRadius: 0,
      fixed: new Matrix4(),
      seed,
      fan: track(toss).right.multiplyScalar((Math.cos(seed) >= 0 ? 1 : -1) * (1.1 + Math.abs(Math.cos(seed))) * sizeAt(toss)),
      size: sizeAt(toss)
    });
  }
  function shed(id: number) {
    const m = targets.get(id);
    if (!m) return;
    // Nearby kills share one sweep. Commit its landing strip before throwing
    // the parts so a later shot cannot pull settled pieces across the floor.
    const last = turns.at(-1);
    if (clock < 54.5 && (!last || last.end < clock + .4)) {
      const start = Math.max(clock, reservedUntil), frame = track(clock);
      const side = Math.sign(m.position.clone().sub(frame.center).dot(frame.right)) || 1;
      turns.push({ start, end: start + 2.85, swing: frame.unit * 1.85 * side });
    }
    m.updateWorldMatrix(true, true);
    const parts = (m.userData.parts ?? []) as Mesh[];
    reservedUntil = Math.max(reservedUntil, clock + 1.25 + parts.length * .105);
    parts.forEach((p, i) => {
      const pos = new Vector3(), s = new Vector3(), q = new Quaternion();
      p.matrixWorld.decompose(pos, q, s);
      addPiece(p.geometry, pos, s, q, clock, Math.min(duration - .24, clock + 1.25 + i * .105), true);
    });
  }
  const reset = () => {
    clock = 0;
    serial = 0;
    harvested = 0;
    turns.length = 0;
    reservedUntil = 0;
    rolledThrough = false;
    heart = -1;
    cracked = false;
    clearedAt = Infinity;
    pieces = [];
    targets.clear();
    stamps.length = 0;
    ball.quaternion.identity();
    lastPoint = rollPoint(0);
    spill.scale.setScalar(1);
    // A few loose materials already lie on the route before the first rescue.
    const samples: Supply[] = ['button', 'bead', 'pin', 'clip', 'eraser', 'spool', 'block', 'pot', 'jar', 'ruler'];
    for (let i = 0; i < 29; i++) {
      const t = 1.05 + i * 1.96;
      const type = samples[t < 18 ? i % 4 : t < 40 ? 4 + i % 4 : 8 + i % 2];
      const k = sizeAt(t) * .5;
      const turn = new Quaternion().setFromAxisAngle(worldUp, i * 1.71);
      if (type === 'pin' || type === 'ruler') turn.multiply(new Quaternion().setFromAxisAngle(spinAxis, 1.52));
      addPiece(supply(type, paints[i % 5]), new Vector3(), new Vector3(k, k, k), turn, 0, t, false);
    }
  };
  const off = [
    bus.on('runstart', reset),
    bus.on('spawn', e => {
      const m = scene.children.find(o => o.userData.raildEnemyId === e.enemyId);
      if (m) {
        targets.set(e.enemyId, m);
        if (!e.letter) {
          stamp(e.worldPosition, sizeAt(clock) * 1.4, brass);
          if (e.kind === 'spill') heart = e.enemyId;
        }
      }
    }),
    bus.on('lock', e => stamp(e.worldPosition, sizeAt(clock) * .9, amber)),
    bus.on('unlock', e => stamp(e.worldPosition, sizeAt(clock) * .65, mint)),
    bus.on('fire', e => { if (!e.letter) stamp(ball.position, sizeAt(clock) * (e.volleySize === 6 ? 2.2 : 1), e.volleySize === 6 ? red : cream); }),
    bus.on('hit', e => {
      stamp(e.worldPosition, sizeAt(clock) * 1.5, cream);
      if (!e.letter && (e.lethal || e.stageCompleted)) shed(e.enemyId);
    }),
    bus.on('kill', e => {
      if (e.enemyId === heart) {
        cracked = true;
        clearedAt = clock;
      }
      targets.delete(e.enemyId);
    }),
    bus.on('miss', e => {
      stamp(e.worldPosition, sizeAt(clock), teal);
      targets.delete(e.enemyId);
    })
  ];
  const contact = new Object3D();
  contact.rotation.x = -Math.PI / 2;
  const tmp = new Object3D(), ballFrame = new Matrix4(), turn = new Quaternion(), normal = new Vector3(), touch = new Vector3(), tint = new Color();
  function update(dt: number, t: number, running: boolean, cameraRotation: Quaternion) {
    clock = t;
    const u = sizeAt(t);
    const p = guidedPoint(t);
    const radius = u * (1 + Math.min(.23, .002 * harvested));
    const delta = p.clone().sub(lastPoint);
    const distance = delta.length();
    if (distance > 1e-5) {
      const axis = normal.crossVectors(worldUp, delta).normalize();
      ball.quaternion.premultiply(turn.setFromAxisAngle(axis, distance / radius));
    }
    lastPoint = p.clone();
    ball.position.copy(p);
    ball.position.y = radius * (.99 + Math.min(.045, harvested * .0007) * Math.abs(Math.sin(t * 6)));
    ball.scale.setScalar(radius);
    ball.updateMatrix();
    ballFrame.copy(ball.matrix);
    shadow.position.set(p.x + radius * .3, .045, p.z - radius * .18);
    shadow.scale.set(radius * 3.25, radius * 2.65, 1);
    if (t >= 57.3 && !rolledThrough) {
      rolledThrough = true;
      if (!cracked && targets.has(heart)) shed(heart);
      stamp(ball.position, u * 2.5, cream);
      bus.emit('bossphase', { phase: 'destroyed' });
    }
    const shellMelt = Math.min(1, Math.max(0, (t - clearedAt) / 1.1));
    const spillScale = (1 - shellMelt * .55) * (1 - Math.min(1, Math.max(0, (t - 57.3) / .85)));
    const source = targets.get(heart);
    strands.visible = !!source && !rolledThrough;
    if (source && strands.visible) {
      const dx = spillOrigin.x - source.position.x, dz = spillOrigin.z - source.position.z, len = Math.max(.1, Math.hypot(dx, dz));
      const ox = dz / len, oz = -dx / len, positions = feeder.attributes.position;
      for (let strip = 0; strip < 2; strip++)for (let i = 0; i <= 32; i++) {
        const f = i / 32, curve = Math.sin(Math.PI * f) * (strip ? 4 : -6) + Math.sin(f * 9 + t * 2) * Math.sin(f * Math.PI) * 1.75;
        const width = (strip ? .45 : 1.2) * (1 + .4 * Math.cos(f * 13 - t * 3));
        for (let j = 0; j < 2; j++) {
          const d = curve + (j ? width : -width);
          positions.setXYZ(strip * 66 + i * 2 + j, source.position.x + dx * f + ox * d, .085, source.position.z + dz * f + oz * d);
        }
      }
      positions.needsUpdate = true;
    }
    spill.scale.set(spillScale, 1, spillScale);
    spill.visible = spillScale > .01;
    contacts.count = 0;
    const contactAt = (x: number, z: number, rx: number, rz: number) => {
      if (contacts.count === 160) return;
      contact.position.set(x, .061, z);
      contact.scale.set(rx, rz, 1);
      contact.updateMatrix();
      contacts.setMatrixAt(contacts.count++, contact.matrix);
    };
    for (const m of targets.values()) if (!m.userData.raildEnemyLetter) contactAt(m.position.x + m.position.y * .24, m.position.z - m.position.y * .14, m.scale.x * 3.65, m.scale.x * 2.15);
    for (const batch of pockets.values()) batch.count = 0;
    for (const v of pieces) {
      const obj = v.mesh;
      if (!v.held) {
        const a = v.span ? Math.min(1, Math.max(0, (t - v.toss) / v.span)) : 1;
        obj.position.lerpVectors(v.start, v.end, a).addScaledVector(v.fan, Math.sin(a * Math.PI));
        obj.position.y += Math.sin(a * Math.PI) * v.size * (.75 + Math.abs(Math.cos(v.seed)));
        obj.scale.copy(v.initial).multiplyScalar(1 - .2 * a);
        obj.quaternion.copy(v.rotation);
        if (v.span) obj.rotateZ(a * v.seed % 6.28);
        if (v.span && a === 1) {
          const bounce = Math.min(1, (t - v.toss - v.span) / .28);
          obj.position.y += Math.sin(bounce * Math.PI) * v.size * .17;
        }
        contactAt(obj.position.x + v.initial.x * .1, obj.position.z, v.initial.x * 2.5, v.initial.z * 1.85);
        if (running && t >= v.catchTime - .22 && Math.hypot(p.x - v.end.x, p.z - v.end.z) < radius + v.initial.x * .24) {
          v.held = true;
          v.caughtRadius = radius;
          harvested++;
          touch.copy(v.end).sub(ball.position);
          touch.y = .28 * radius;
          touch.normalize().applyQuaternion(turn.copy(ball.quaternion).invert());
          obj.position.copy(touch).multiplyScalar(.96);
          obj.scale.copy(v.initial).multiplyScalar(.39 / radius);
          obj.quaternion.premultiply(turn);
          obj.updateMatrix();
          v.fixed.copy(obj.matrix);
          stamp(v.end, u * .85, mint, true);
        }
      }
      if (v.held) {
        obj.matrix.multiplyMatrices(ballFrame, v.fixed);
        // Earlier rescues move out with the shell but keep their physical size.
        obj.matrix.scale(normal.setScalar(v.caughtRadius / radius));
      } else obj.updateMatrix();
      const b = pockets.get(v.geometry)!;
      b.setMatrixAt(b.count++, obj.matrix);
    }
    contacts.instanceMatrix.needsUpdate = true;
    for (const batch of pockets.values()) batch.instanceMatrix.needsUpdate = true;
    for (const m of targets.values()) recoverDenied(m, dt);
    ripples.count = 0;
    for (let j = stamps.length - 1; j >= 0; j--) {
      const s = stamps[j];
      s.age += dt;
      const f = s.age / .32;
      if (f >= 1) {
        stamps.splice(j, 1);
        continue;
      }
      tmp.position.copy(s.pos);
      tmp.quaternion.copy(cameraRotation);
      if (s.floor) {
        tmp.position.y = .09;
        tmp.rotation.set(-Math.PI / 2, 0, 0);
      }
      tmp.scale.setScalar(s.r * (.35 + 1.5 * f));
      tmp.updateMatrix();
      ripples.setMatrixAt(ripples.count, tmp.matrix);
      ripples.setColorAt(ripples.count++, tint.set(s.color).multiplyScalar(1 - f * .7));
    }
    ripples.instanceMatrix.needsUpdate = true;
    if (ripples.instanceColor) ripples.instanceColor.needsUpdate = true;
  }
  return {
    update,
    details: () => [`${harvested} supplies gathered`, cracked ? 'Spill cores cracked' : 'Bench swept'],
    dispose: () => {
      off.forEach(f => f());
      group.removeFromParent();
    }
  };
}
