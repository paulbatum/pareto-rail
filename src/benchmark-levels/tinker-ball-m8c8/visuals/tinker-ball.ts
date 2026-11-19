import {
  CatmullRomCurve3,
  CircleGeometry,
  Group,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  Quaternion,
  Scene,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from 'three';
import { sampleRailFrame } from '../../../engine/rail';
import { baseBallRadiusAt } from '../gameplay';
import {
  CREAM_WHITE,
  MINT_GREEN,
  SKY_TEAL,
  SUN_YELLOW,
  WOOD_DARK,
  sharedBasicMaterial,
  sharedStandardMaterial,
} from './palette';
import { createSupplyMesh, type SupplyKind } from './supplies';

const MAX_FLOOR_DEBRIS = 30;
const MAX_ATTACHED_PIECES = 22;
const UP = new Vector3(0, 1, 0);

type RoadSupplySpec = {
  u: number;
  lateral: number;
  kind: SupplyKind;
  scale: number;
  colorSeed: number;
  spawned: boolean;
};

function buildRoadSupplies(): RoadSupplySpec[] {
  const specs: RoadSupplySpec[] = [];
  const tier0: SupplyKind[] = ['button', 'bead', 'paperclip', 'pin'];
  const tier1: SupplyKind[] = ['spool', 'eraser', 'paintpot', 'block'];
  const tier2: SupplyKind[] = ['ruler', 'clothespin', 'cardboard', 'jar', 'pencil'];

  // 42 loose stray craft supplies resting organically along the worktable scratches!
  for (let i = 0; i < 42; i += 1) {
    const u = 0.015 + (i / 42) * 0.91;
    const tier = u < 0.23 ? tier0 : u < 0.50 ? tier1 : tier2;
    const kind = tier[i % tier.length];
    const scale = u < 0.23 ? 0.72 : u < 0.50 ? 1.15 : 1.55;
    const side = ((i % 3) - 1) * (u < 0.23 ? 1.2 : u < 0.50 ? 1.9 : 2.6);
    specs.push({
      u,
      lateral: side,
      kind,
      scale,
      colorSeed: i * 3 + 1,
      spawned: false,
    });
  }
  return specs;
}

type FloorPiece = {
  mesh: Group;
  kind: SupplyKind;
  pos: Vector3;
  vel: Vector3;
  spinAxis: Vector3;
  spinSpeed: number;
  bounces: number;
  age: number;
  targetScale: number;
  railU: number;
};

type AttachedPiece = {
  mesh: Group;
  dir: Vector3; // unit local direction on ball surface
  embedRatio: number;
  baseScale: number;
  popAge: number;
};

export type TinkerBallSystem = {
  root: Group;
  readonly ballPosition: Vector3;
  readonly currentRadius: number;
  readonly lateralOffset: number;
  readonly lateralVelocity: number;
  readonly attachedCount: number;
  scatterDebris(
    origin: Vector3,
    pieces: SupplyKind[],
    supplyScale: number,
    colorSeed: number,
    curve: CatmullRomCurve3,
    runProgress: number,
    lateralHint?: number,
  ): void;
  update(
    dt: number,
    elapsed: number,
    running: boolean,
    runTime: number,
    runProgress: number,
    curve: CatmullRomCurve3,
    onPickup?: (kind: SupplyKind, count: number) => void,
  ): void;
  reset(): void;
  dispose(): void;
};

const marbleGeo = new SphereGeometry(1, 20, 16);
const ribbonGeo = new TorusGeometry(0.92, 0.14, 8, 22);
const shadowGeo = new CircleGeometry(1.18, 18);
shadowGeo.rotateX(-Math.PI / 2);

function markIgnoreOcclusion(obj: Group | Mesh) {
  obj.userData.raildIgnoreOcclusion = true;
  obj.traverse((child) => {
    child.userData.raildIgnoreOcclusion = true;
  });
}

export function createTinkerBallSystem(scene: Scene): TinkerBallSystem {
  const root = new Group();
  const ballGroup = new Group();
  const spinGroup = new Group();
  const floorGroup = new Group();

  // Swirled cat's-eye glass marble core (clearly reads as rolling from frame 0!)
  const coreSphere = new Mesh(
    marbleGeo,
    sharedStandardMaterial('tinker-marble-core', {
      color: SKY_TEAL,
      roughness: 0.14,
      metalness: 0.12,
    }),
  );
  const swirlA = new Mesh(
    ribbonGeo,
    sharedStandardMaterial('tinker-marble-swirl-a', { color: CREAM_WHITE, roughness: 0.2, metalness: 0.08 }),
  );
  swirlA.rotation.x = 0.7;
  const swirlB = new Mesh(
    ribbonGeo,
    sharedStandardMaterial('tinker-marble-swirl-b', { color: SUN_YELLOW, roughness: 0.22, metalness: 0.1 }),
  );
  swirlB.rotation.set(1.2, 0.9, 0.4);
  const swirlC = new Mesh(
    ribbonGeo,
    sharedStandardMaterial('tinker-marble-swirl-c', { color: MINT_GREEN, roughness: 0.2, metalness: 0.08 }),
  );
  swirlC.rotation.set(-0.6, 1.4, 0.8);

  const coreVisual = new Group();
  coreVisual.add(coreSphere, swirlA, swirlB, swirlC);
  spinGroup.add(coreVisual);

  const shadowMat = new MeshBasicMaterial({
    color: WOOD_DARK,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
  });
  const contactShadow = new Mesh(shadowGeo, shadowMat);
  contactShadow.position.y = 0.06;

  ballGroup.add(spinGroup);
  root.add(ballGroup, contactShadow, floorGroup);
  markIgnoreOcclusion(root);
  scene.add(root);

  const floorPieces: FloorPiece[] = [];
  const attachedPieces: AttachedPiece[] = [];
  const roadSupplies = buildRoadSupplies();
  let nextRoadIndex = 0;

  const ballPosition = new Vector3(-115, 0.58, 113);
  const prevBallPosition = ballPosition.clone();
  const moveVec = new Vector3();
  const rollAxis = new Vector3(1, 0, 0);
  const deltaQuat = new Quaternion();
  const invSpinQuat = new Quaternion();
  const localDir = new Vector3();
  const tmpTarget = new Vector3();
  const tmpToPiece = new Vector3();

  let currentRadius = 0.58;
  let bonusRadius = 0;
  let lateralOffset = 0;
  let lateralVelocity = 0;
  let bouncePulse = 0;
  let totalAttached = 0;
  let seedTick = 1;

  function removeOldestFloorPiece() {
    const oldest = floorPieces.shift();
    if (oldest) oldest.mesh.removeFromParent();
  }

  function removeOldestAttachedPiece() {
    const oldest = attachedPieces.shift();
    if (oldest) oldest.mesh.removeFromParent();
  }

  function scatterDebris(
    origin: Vector3,
    pieces: SupplyKind[],
    supplyScale: number,
    colorSeed: number,
    curve: CatmullRomCurve3,
    runProgress: number,
    lateralHint = 0,
  ) {
    // Land the rescued pieces slightly ahead of the ball on the tabletop so the
    // ball visibly arcs through every fresh debris field directly ahead of camera!
    const aheadBaseU = MathUtils.clamp(runProgress + 0.022, 0.01, 0.985);
    const aheadFrame = sampleRailFrame(curve, aheadBaseU);

    // Pick a gentle lateral bias based on where the enemy broke apart (clamped
    // inside the ball's reachable carve lane)
    const clusterSide = MathUtils.clamp(lateralHint, -4.2, 4.2);

    for (let i = 0; i < pieces.length; i += 1) {
      if (floorPieces.length >= MAX_FLOOR_DEBRIS) removeOldestFloorPiece();

      const kind = pieces[i];
      const idx = colorSeed + i * 2 + (seedTick += 1);
      const mesh = createSupplyMesh(kind, idx, supplyScale * 0.85);
      markIgnoreOcclusion(mesh);

      // Compute organic spread around the ahead debris patch on Y = 0
      const angle = (i / Math.max(1, pieces.length)) * Math.PI * 2 + (idx % 7) * 0.45;
      const spreadR = 0.9 + ((idx * 37) % 100) / 100 * (2.6 + currentRadius * 0.9);
      const forwardSpread = (((idx * 53) % 100) / 100 - 0.3) * (6.5 + currentRadius * 2.2);

      tmpTarget
        .copy(aheadFrame.position)
        .addScaledVector(aheadFrame.right, clusterSide + Math.cos(angle) * spreadR)
        .addScaledVector(aheadFrame.tangent, forwardSpread);
      tmpTarget.y = 0.25 + supplyScale * 0.25;

      // Parabolic flight time ~0.42..0.68s from enemy break position to landing spot
      const flightTime = 0.42 + ((idx * 19) % 100) / 100 * 0.26;
      const startPos = origin.clone();
      startPos.x += Math.cos(angle) * 0.55;
      startPos.z += Math.sin(angle) * 0.55;

      const gravity = 28;
      const vx = (tmpTarget.x - startPos.x) / flightTime;
      const vz = (tmpTarget.z - startPos.z) / flightTime;
      const vy = (tmpTarget.y - startPos.y + 0.5 * gravity * flightTime * flightTime) / flightTime;

      const axis = new Vector3(
        Math.sin(idx * 1.7),
        Math.cos(idx * 2.3),
        Math.sin(idx * 3.1 + 0.7),
      );
      if (axis.lengthSq() < 0.001) axis.set(1, 0, 0);
      axis.normalize();

      mesh.position.copy(startPos);
      mesh.rotation.set(idx * 0.5, idx * 0.9, idx * 0.3);
      floorGroup.add(mesh);

      floorPieces.push({
        mesh,
        kind,
        pos: startPos,
        vel: new Vector3(vx, Math.min(18, vy), vz),
        spinAxis: axis,
        spinSpeed: 5.5 + (idx % 5) * 1.4,
        bounces: 0,
        age: 0,
        targetScale: supplyScale * 0.85,
        railU: aheadBaseU,
      });
    }
  }

  function attachPieceToBall(piece: FloorPiece, onPickup?: (kind: SupplyKind, count: number) => void) {
    if (attachedPieces.length >= MAX_ATTACHED_PIECES) removeOldestAttachedPiece();

    // Transform piece's world offset into ball's spinning local coordinate frame
    invSpinQuat.copy(spinGroup.quaternion).invert();
    localDir.subVectors(piece.pos, ballPosition).applyQuaternion(invSpinQuat);
    if (localDir.lengthSq() < 0.0001) {
      localDir.set(Math.sin(totalAttached * 2.3), Math.cos(totalAttached * 1.7), 0.5);
    }
    localDir.normalize();

    const embedRatio = 0.86 + (totalAttached % 4) * 0.04;
    const mesh = piece.mesh;
    mesh.removeFromParent();
    mesh.position.copy(localDir).multiplyScalar(currentRadius * embedRatio);
    // Preserve world orientation relative to the spinning ball!
    mesh.quaternion.premultiply(invSpinQuat);
    spinGroup.add(mesh);

    attachedPieces.push({
      mesh,
      dir: localDir.clone(),
      embedRatio,
      baseScale: piece.targetScale * 1.24,
      popAge: 0,
    });

    totalAttached += 1;
    bonusRadius = Math.min(0.42, totalAttached * 0.0045);
    bouncePulse = Math.min(1.0, bouncePulse + 0.32);
    onPickup?.(piece.kind, totalAttached);
  }

  function update(
    dt: number,
    elapsed: number,
    running: boolean,
    runTime: number,
    runProgress: number,
    curve: CatmullRomCurve3,
    onPickup?: (kind: SupplyKind, count: number) => void,
  ) {
    const safeDt = Math.min(dt, 0.05);

    if (!running) {
      // Attract mode: charming marble sitting on sunlit scratch road ahead of start camera!
      const frame0 = sampleRailFrame(curve, 0.006);
      currentRadius = 0.62;
      coreVisual.scale.setScalar(currentRadius);
      ballPosition.set(frame0.position.x, currentRadius + Math.abs(Math.sin(elapsed * 2.6)) * 0.08, frame0.position.z);
      ballGroup.position.copy(ballPosition);
      contactShadow.position.set(ballPosition.x, 0.06, ballPosition.z);
      contactShadow.scale.setScalar(currentRadius * 1.15);
      // Gentle playful idle roll
      rollAxis.set(frame0.right.x, 0, frame0.right.z).normalize();
      deltaQuat.setFromAxisAngle(rollAxis, safeDt * 1.2);
      spinGroup.quaternion.premultiply(deltaQuat);
      lateralOffset = 0;
      lateralVelocity = 0;
      prevBallPosition.copy(ballPosition);
      return;
    }

    // 1. Target ball radius grows smoothly with scale tier + rescued supplies!
    const targetRadius = baseBallRadiusAt(runTime) + bonusRadius;
    currentRadius += (targetRadius - currentRadius) * Math.min(1, safeDt * 4.5);

    // 1b. Stream loose stray tabletop supplies onto the road just ahead of the ball!
    while (nextRoadIndex < roadSupplies.length && roadSupplies[nextRoadIndex].u <= runProgress + 0.055) {
      const spec = roadSupplies[nextRoadIndex];
      nextRoadIndex += 1;
      if (spec.spawned) continue;
      spec.spawned = true;
      if (floorPieces.length >= MAX_FLOOR_DEBRIS) removeOldestFloorPiece();
      const rf = sampleRailFrame(curve, spec.u);
      const pos = new Vector3(
        rf.position.x + rf.right.x * spec.lateral,
        0.24 + spec.scale * 0.24,
        rf.position.z + rf.right.z * spec.lateral,
      );
      const mesh = createSupplyMesh(spec.kind, spec.colorSeed, spec.scale);
      markIgnoreOcclusion(mesh);
      mesh.position.copy(pos);
      mesh.rotation.set(spec.kind === 'pin' ? Math.PI / 2 : 0, spec.colorSeed * 0.9, 0);
      floorGroup.add(mesh);
      floorPieces.push({
        mesh,
        kind: spec.kind,
        pos,
        vel: new Vector3(0, 0, 0),
        spinAxis: new Vector3(0, 1, 0),
        spinSpeed: 0,
        bounces: 1,
        age: 0.4,
        targetScale: spec.scale,
        railU: spec.u,
      });
    }

    // 2. Place ball cleanly on tabletop ahead of camera in lower-center foreground
    const leadU = MathUtils.clamp(runProgress + 0.0055 + currentRadius * 0.0038, 0, 0.999);
    const frame = sampleRailFrame(curve, leadU);
    const forwardFlat = new Vector3(frame.tangent.x, 0, frame.tangent.z);
    if (forwardFlat.lengthSq() < 0.0001) forwardFlat.set(1, 0, 0);
    forwardFlat.normalize();
    const rightFlat = new Vector3(frame.right.x, 0, frame.right.z);
    if (rightFlat.lengthSq() < 0.0001) rightFlat.set(0, 0, 1);
    rightFlat.normalize();

    // 3. Scan ahead for fresh floor debris clusters so the ball deliberately arcs through them!
    let sumLateral = 0;
    let sumWeight = 0;
    const lookAheadMax = 14 + currentRadius * 6.5;

    for (let i = 0; i < floorPieces.length; i += 1) {
      const fp = floorPieces[i];
      tmpToPiece.subVectors(fp.pos, ballPosition);
      const along = tmpToPiece.x * forwardFlat.x + tmpToPiece.z * forwardFlat.z;
      if (along < -1.0 || along > lookAheadMax) continue;
      const lat = tmpToPiece.x * rightFlat.x + tmpToPiece.z * rightFlat.z;
      if (Math.abs(lat) > 7.5 + currentRadius * 1.6) continue;
      const weight = 1 / (1 + Math.max(0, along) * 0.16);
      sumLateral += lat * weight;
      sumWeight += weight;
    }

    const maxCarve = 2.6 + currentRadius * 1.15;
    const desiredLateral = sumWeight > 0.01
      ? MathUtils.clamp(lateralOffset + sumLateral / sumWeight, -maxCarve, maxCarve)
      : Math.sin(runTime * 1.15) * (0.45 + currentRadius * 0.15);

    // Smooth critically-damped lateral carve spring
    const stiffness = 14;
    const damping = 6.2;
    const accel = (desiredLateral - lateralOffset) * stiffness - lateralVelocity * damping;
    lateralVelocity += accel * safeDt;
    lateralOffset = MathUtils.clamp(lateralOffset + lateralVelocity * safeDt, -maxCarve, maxCarve);

    // 4. Final tabletop ball position + lively pickup squash/bounce!
    bouncePulse = Math.max(0, bouncePulse - safeDt * 3.8);
    const hopLift = Math.sin(bouncePulse * Math.PI) * currentRadius * 0.16;

    ballPosition.set(
      frame.position.x + rightFlat.x * lateralOffset,
      currentRadius + hopLift,
      frame.position.z + rightFlat.z * lateralOffset,
    );
    ballGroup.position.copy(ballPosition);

    // Squash/stretch slightly on pickup bounce
    const squash = 1 + Math.sin(bouncePulse * Math.PI) * 0.09;
    ballGroup.scale.set(1 / Math.sqrt(squash), squash, 1 / Math.sqrt(squash));

    // Scale core marble visual & update contact shadow
    coreVisual.scale.setScalar(currentRadius * 0.92);
    contactShadow.position.set(ballPosition.x, 0.06, ballPosition.z);
    contactShadow.scale.setScalar(currentRadius * 1.24);

    // 5. True rolling rotation around unit axis UP x moveDir!
    moveVec.subVectors(ballPosition, prevBallPosition);
    moveVec.y = 0;
    const dist = moveVec.length();
    if (dist > 0.0005 && dist < 12) {
      rollAxis.crossVectors(UP, moveVec);
      if (rollAxis.lengthSq() > 0.00001) {
        rollAxis.normalize();
        const angle = dist / Math.max(0.35, currentRadius);
        deltaQuat.setFromAxisAngle(rollAxis, angle);
        spinGroup.quaternion.premultiply(deltaQuat);
      }
    }
    prevBallPosition.copy(ballPosition);

    // 6. Update floor debris physics & stick pieces when ball rolls over them!
    const gravity = 28;
    const pickupRadius = currentRadius + 1.55 + currentRadius * 0.35;
    const pickupRadiusSq = pickupRadius * pickupRadius;

    for (let i = floorPieces.length - 1; i >= 0; i -= 1) {
      const fp = floorPieces[i];
      fp.age += safeDt;

      // Parabolic motion + bounce onto tabletop Y = 0
      const floorY = 0.22 + fp.targetScale * 0.24;
      if (fp.pos.y > floorY || fp.vel.y > 0) {
        fp.vel.y -= gravity * safeDt;
        fp.pos.addScaledVector(fp.vel, safeDt);
        if (fp.pos.y <= floorY) {
          fp.pos.y = floorY;
          if (fp.bounces === 0 && Math.abs(fp.vel.y) > 2.2) {
            fp.vel.y = Math.abs(fp.vel.y) * 0.34;
            fp.vel.x *= 0.42;
            fp.vel.z *= 0.42;
            fp.bounces += 1;
          } else {
            fp.vel.set(0, 0, 0);
          }
        }
        deltaQuat.setFromAxisAngle(fp.spinAxis, fp.spinSpeed * safeDt);
        fp.mesh.quaternion.premultiply(deltaQuat);
      } else {
        // Gentle inviting twinkle bob while sitting on the table
        fp.mesh.rotation.y += safeDt * 0.65;
      }

      fp.mesh.position.copy(fp.pos);

      // Check pickup by the rolling ball (allow magnetic snag once near floor!)
      const dx = fp.pos.x - ballPosition.x;
      const dz = fp.pos.z - ballPosition.z;
      const distSq = dx * dx + dz * dz;
      const closeVertically = fp.pos.y <= currentRadius * 2.2 + 1.8;

      if (distSq <= pickupRadiusSq && closeVertically && fp.age > 0.16) {
        floorPieces.splice(i, 1);
        attachPieceToBall(fp, onPickup);
        continue;
      }

      // Cull pieces left far behind the ball
      const along = dx * forwardFlat.x + dz * forwardFlat.z;
      if (along < -14 || fp.age > 9.0) {
        fp.mesh.removeFromParent();
        floorPieces.splice(i, 1);
      }
    }

    // 7. Keep attached pieces riding smoothly on the ball's growing uneven crust!
    for (let i = 0; i < attachedPieces.length; i += 1) {
      const ap = attachedPieces[i];
      ap.popAge = Math.min(1, ap.popAge + safeDt * 6.5);
      const pop = 1 + Math.sin(ap.popAge * Math.PI) * 0.28;
      ap.mesh.scale.setScalar(ap.baseScale * pop);
      ap.mesh.position.copy(ap.dir).multiplyScalar(currentRadius * ap.embedRatio);
    }
  }

  function reset() {
    for (const fp of floorPieces) fp.mesh.removeFromParent();
    floorPieces.length = 0;
    for (const ap of attachedPieces) ap.mesh.removeFromParent();
    attachedPieces.length = 0;
    for (const rs of roadSupplies) rs.spawned = false;
    nextRoadIndex = 0;
    totalAttached = 0;
    bonusRadius = 0;
    currentRadius = 0.58;
    lateralOffset = 0;
    lateralVelocity = 0;
    bouncePulse = 0;
    spinGroup.quaternion.identity();
    ballGroup.scale.setScalar(1);
  }

  function dispose() {
    reset();
    root.removeFromParent();
    shadowMat.dispose();
  }

  return {
    root,
    get ballPosition() {
      return ballPosition;
    },
    get currentRadius() {
      return currentRadius;
    },
    get lateralOffset() {
      return lateralOffset;
    },
    get lateralVelocity() {
      return lateralVelocity;
    },
    get attachedCount() {
      return totalAttached;
    },
    scatterDebris,
    update,
    reset,
    dispose,
  };
}
