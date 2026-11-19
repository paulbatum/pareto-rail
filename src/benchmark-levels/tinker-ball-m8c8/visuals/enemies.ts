import {
  Color,
  Group,
  IcosahedronGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  SphereGeometry,
  TorusGeometry,
} from 'three';
import {
  CORAL_RED,
  DENY_CRIMSON,
  GLUE_AMBER,
  GLUE_RING,
  GLUE_TAR,
  LOCK_GOLD,
  LOCK_MINT,
  hdr,
  sharedStandardMaterial,
} from './palette';
import { createSupplyMesh, type SupplyKind } from './supplies';

export type TinkerEnemyKind =
  | 'beetle'
  | 'walker'
  | 'bird'
  | 'crawler'
  | 'tower'
  | 'glob'
  | 'spill-core'
  | 'spill-heart';

const coreGeo = new IcosahedronGeometry(0.65, 1);
const dropletGeo = new SphereGeometry(0.24, 8, 6);
const ringGeo = new TorusGeometry(0.86, 0.085, 8, 22);
const lockHaloGeo = new TorusGeometry(1.12, 0.075, 8, 24);

export type EnemyVisualHandles = {
  kind: TinkerEnemyKind;
  coreMesh: Mesh;
  coreMat: MeshStandardMaterial;
  ringMesh: Mesh;
  ringMat: MeshBasicMaterial;
  lockHalo: Mesh;
  lockHaloMat: MeshBasicMaterial;
  baseRingColor: Color;
  parts: {
    leftWing?: Object3D;
    rightWing?: Object3D;
    beakTop?: Object3D;
    beakBottom?: Object3D;
    legs?: Object3D[];
    orbitRing?: Object3D;
    armorRing?: Object3D;
  };
  locked: boolean;
  denyTimer: number;
  hitFlash: number;
  rescuePieces: SupplyKind[];
  supplyScale: number;
  colorSeed: number;
};

let spawnCounter = 0;

function buildCoreCluster(scale: number, ringColor: Color) {
  const coreMat = new MeshStandardMaterial({
    color: GLUE_TAR.clone(),
    emissive: new Color(0x1f0b24),
    roughness: 0.14,
    metalness: 0.25,
    flatShading: true,
  });
  const blobMat = sharedStandardMaterial('glue-blob-tar', {
    color: GLUE_TAR,
    roughness: 0.14,
    metalness: 0.28,
    flatShading: true,
  });
  const ringMat = new MeshBasicMaterial({
    color: ringColor.clone(),
  });
  const lockHaloMat = new MeshBasicMaterial({
    color: hdr(LOCK_GOLD, 1.5),
    transparent: true,
    opacity: 0,
  });

  const coreGroup = new Group();
  const coreMesh = new Mesh(coreGeo, coreMat);
  coreMesh.scale.setScalar(scale);
  coreGroup.add(coreMesh);

  // Sticky tar lobes clinging around the core so it reads as dark viscous glue
  for (let i = 0; i < 4; i += 1) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    const lobe = new Mesh(dropletGeo, blobMat);
    lobe.scale.setScalar(scale * 0.9);
    lobe.position.set(Math.cos(a) * 0.48 * scale, Math.sin(a * 1.5) * 0.28 * scale, Math.sin(a) * 0.48 * scale);
    coreGroup.add(lobe);
  }

  const ringMesh = new Mesh(ringGeo, ringMat);
  ringMesh.scale.setScalar(scale);
  coreGroup.add(ringMesh);

  const lockHalo = new Mesh(lockHaloGeo, lockHaloMat);
  lockHalo.scale.setScalar(scale);
  lockHalo.visible = false;
  coreGroup.add(lockHalo);

  return { coreGroup, coreMesh, coreMat, ringMesh, ringMat, lockHalo, lockHaloMat };
}

export function createGlueEnemyMesh(kind: TinkerEnemyKind): Group {
  const seed = (spawnCounter += 1);
  const group = new Group();
  const parts: EnemyVisualHandles['parts'] = {};

  let coreScale = 0.85;
  let ringColor = GLUE_RING;
  let rescuePieces: SupplyKind[] = ['button', 'bead', 'paperclip', 'pin'];
  let supplyScale = 0.72;

  if (kind === 'beetle') {
    coreScale = 0.88;
    ringColor = GLUE_RING;
    rescuePieces = ['button', 'button', 'bead', 'paperclip', 'pin'];
    supplyScale = 0.72;
  } else if (kind === 'walker') {
    coreScale = 1.12;
    ringColor = GLUE_AMBER;
    rescuePieces = ['pencil', 'pencil', 'ruler', 'eraser', 'button'];
    supplyScale = 1.0;
  } else if (kind === 'bird') {
    coreScale = 1.05;
    ringColor = CORAL_RED;
    rescuePieces = ['cardboard', 'cardboard', 'clothespin', 'block', 'bead'];
    supplyScale = 1.05;
  } else if (kind === 'crawler') {
    coreScale = 1.28;
    ringColor = GLUE_RING;
    rescuePieces = ['spool', 'spool', 'paintpot', 'block', 'eraser'];
    supplyScale = 1.18;
  } else if (kind === 'tower') {
    coreScale = 1.65;
    ringColor = GLUE_AMBER;
    rescuePieces = ['jar', 'ruler', 'ruler', 'cardboard', 'clothespin', 'spool'];
    supplyScale = 1.45;
  } else if (kind === 'glob') {
    coreScale = 0.8;
    ringColor = DENY_CRIMSON;
    rescuePieces = ['bead', 'button'];
    supplyScale = 0.7;
  } else if (kind === 'spill-core') {
    coreScale = 2.35;
    ringColor = GLUE_RING;
    rescuePieces = ['ruler', 'jar', 'spool', 'paintpot', 'block', 'cardboard', 'eraser', 'button'];
    supplyScale = 1.55;
  } else if (kind === 'spill-heart') {
    coreScale = 3.45;
    ringColor = GLUE_AMBER;
    rescuePieces = ['jar', 'ruler', 'cardboard', 'clothespin', 'spool', 'paintpot', 'block', 'pencil', 'eraser', 'button'];
    supplyScale = 1.75;
  }

  const { coreGroup, coreMesh, coreMat, ringMesh, ringMat, lockHalo, lockHaloMat } = buildCoreCluster(coreScale, ringColor);
  group.add(coreGroup);

  switch (kind) {
    case 'beetle': {
      // Domed colorful sewing-button carapace + thread-spool/bead shoulders + paperclip legs + pin antennae
      const shell = createSupplyMesh('button', seed, 1.85);
      shell.position.set(0, 0.56, 0);
      shell.rotation.x = 0.25;
      const tailButton = createSupplyMesh('button', seed + 2, 1.25);
      tailButton.position.set(0, 0.34, -0.58);
      tailButton.rotation.x = -0.45;
      const leftBead = createSupplyMesh('bead', seed + 1, 1.05);
      leftBead.position.set(-0.68, 0.16, 0.18);
      const rightBead = createSupplyMesh('bead', seed + 4, 1.05);
      rightBead.position.set(0.68, 0.16, 0.18);
      group.add(shell, tailButton, leftBead, rightBead);

      // Pin antennae
      const antL = createSupplyMesh('pin', seed + 3, 1.05);
      antL.position.set(-0.28, 0.48, 0.55);
      antL.rotation.set(0.55, 0, 0.35);
      const antR = createSupplyMesh('pin', seed + 5, 1.05);
      antR.position.set(0.28, 0.48, 0.55);
      antR.rotation.set(0.55, 0, -0.35);
      group.add(antL, antR);

      // Skittering paperclip legs
      const legs: Object3D[] = [];
      for (const side of [-1, 1]) {
        for (let i = 0; i < 3; i += 1) {
          const leg = createSupplyMesh('paperclip', seed + i, 1.15);
          leg.position.set(side * 0.68, -0.25, (i - 1) * 0.42);
          leg.rotation.set(0, 0, side * 0.65);
          group.add(leg);
          legs.push(leg);
        }
      }
      parts.legs = legs;
      break;
    }

    case 'walker': {
      // Perched adhesive core with 4 articulated #2 pencil & ruler strider legs + eraser crown
      const crown = createSupplyMesh('eraser', seed, 1.45);
      crown.position.set(0, 0.82, 0);
      crown.rotation.y = 0.4;
      const capPot = createSupplyMesh('paintpot', seed + 2, 0.95);
      capPot.position.set(0, 1.25, -0.15);
      group.add(crown, capPot);

      const legs: Object3D[] = [];
      const legCoords = [
        [-0.78, -0.55, 0.55, 0.32, 'pencil'],
        [0.78, -0.55, 0.55, -0.32, 'pencil'],
        [-0.86, -0.55, -0.55, 0.36, 'ruler'],
        [0.86, -0.55, -0.55, -0.36, 'ruler'],
      ] as const;
      for (let i = 0; i < legCoords.length; i += 1) {
        const [lx, ly, lz, rz, supply] = legCoords[i];
        const pivot = new Group();
        pivot.position.set(lx * 0.55, 0.05, lz * 0.55);
        const legMesh = createSupplyMesh(supply, seed + i, supply === 'ruler' ? 0.72 : 1.05);
        if (supply === 'ruler') {
          legMesh.rotation.z = Math.PI / 2;
        }
        legMesh.position.set(lx * 0.35, ly, 0);
        pivot.rotation.z = rz;
        pivot.add(legMesh);
        group.add(pivot);
        legs.push(pivot);
      }
      parts.legs = legs;
      break;
    }

    case 'bird': {
      // Folded corrugated cardboard flapping wings + snapping wooden clothespin beak + wooden block tail
      const leftWing = new Group();
      leftWing.position.set(-0.55, 0.12, 0);
      const lwMesh = createSupplyMesh('cardboard', seed, 1.22);
      lwMesh.position.set(-0.88, 0, 0);
      lwMesh.rotation.y = 0.14;
      leftWing.add(lwMesh);

      const rightWing = new Group();
      rightWing.position.set(0.55, 0.12, 0);
      const rwMesh = createSupplyMesh('cardboard', seed + 2, 1.22);
      rwMesh.position.set(0.88, 0, 0);
      rwMesh.rotation.y = -0.14;
      rightWing.add(rwMesh);

      const beakTop = createSupplyMesh('clothespin', seed + 1, 1.25);
      beakTop.position.set(0, 0.1, 0.85);
      beakTop.rotation.y = -Math.PI / 2;

      const tail = createSupplyMesh('block', seed + 4, 0.92);
      tail.position.set(0, 0.16, -0.92);
      tail.rotation.set(0.35, Math.PI / 4, 0);

      group.add(leftWing, rightWing, beakTop, tail);
      parts.leftWing = leftWing;
      parts.rightWing = rightWing;
      parts.beakTop = beakTop;
      break;
    }

    case 'crawler': {
      // Twin thread spools + paint pot crest + alphabet block side armor + paperclip springs
      const spoolL = createSupplyMesh('spool', seed, 1.35);
      spoolL.position.set(-0.95, 0.05, 0);
      spoolL.rotation.z = Math.PI / 2;
      const spoolR = createSupplyMesh('spool', seed + 2, 1.35);
      spoolR.position.set(0.95, 0.05, 0);
      spoolR.rotation.z = Math.PI / 2;
      const pot = createSupplyMesh('paintpot', seed + 4, 1.4);
      pot.position.set(0, 1.0, 0);
      const block = createSupplyMesh('block', seed + 1, 1.15);
      block.position.set(0, -0.15, -0.88);
      group.add(spoolL, spoolR, pot, block);

      const legs: Object3D[] = [];
      for (const side of [-1, 1]) {
        const foot = createSupplyMesh('eraser', seed + (side > 0 ? 1 : 0), 1.15);
        foot.position.set(side * 0.72, -0.78, 0.22);
        group.add(foot);
        legs.push(foot);
      }
      parts.legs = legs;
      break;
    }

    case 'tower': {
      // Glass mason jar torso + rotating crossed wooden rulers + cardboard shields + clothespin pincers
      const jar = createSupplyMesh('jar', seed, 1.48);
      jar.position.set(0, 1.35, 0);
      group.add(jar);

      const armorRing = new Group();
      const rulerA = createSupplyMesh('ruler', seed, 1.18);
      rulerA.position.set(0, 0.25, 1.12);
      const rulerB = createSupplyMesh('ruler', seed + 1, 1.18);
      rulerB.position.set(0, -0.25, -1.12);
      rulerB.rotation.y = Math.PI;
      const cardL = createSupplyMesh('cardboard', seed + 2, 1.15);
      cardL.position.set(-1.45, 0.15, 0);
      cardL.rotation.z = Math.PI / 2;
      const cardR = createSupplyMesh('cardboard', seed + 3, 1.15);
      cardR.position.set(1.45, 0.15, 0);
      cardR.rotation.z = -Math.PI / 2;
      armorRing.add(rulerA, rulerB, cardL, cardR);
      group.add(armorRing);
      parts.armorRing = armorRing;

      const legs: Object3D[] = [];
      for (const side of [-1, 1]) {
        const pincer = createSupplyMesh('clothespin', seed + (side > 0 ? 2 : 0), 1.45);
        pincer.position.set(side * 1.15, -1.05, 0.55);
        pincer.rotation.y = side * 0.6;
        group.add(pincer);
        legs.push(pincer);
      }
      parts.legs = legs;
      break;
    }

    case 'glob': {
      // Sticky flying glue glob trapping a bright glass bead inside
      const trapped = createSupplyMesh('bead', seed, 0.95);
      trapped.position.set(0, 0.12, 0.36);
      group.add(trapped);
      break;
    }

    case 'spill-core': {
      // Boss outer core: swirling stolen supplies layered around a large black adhesive heart
      const orbitRing = new Group();
      const shellItems: Array<[SupplyKind, number, number, number, number]> = [
        ['ruler', 0, 1.85, 0.3, 1.05],
        ['spool', Math.PI * 0.5, 1.75, -0.25, 1.4],
        ['cardboard', Math.PI, 1.9, 0.25, 1.25],
        ['paintpot', Math.PI * 1.5, 1.75, -0.2, 1.45],
        ['block', Math.PI * 0.25, 1.85, 0.75, 1.2],
        ['clothespin', Math.PI * 1.25, 1.85, -0.75, 1.35],
      ];
      for (let i = 0; i < shellItems.length; i += 1) {
        const [sKind, angle, radius, y, sc] = shellItems[i];
        const m = createSupplyMesh(sKind, seed + i, sc);
        m.position.set(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
        m.rotation.set(i * 0.5, angle, i * 0.3);
        orbitRing.add(m);
      }
      group.add(orbitRing);
      parts.orbitRing = orbitRing;
      break;
    }

    case 'spill-heart': {
      // Boss central heart: colossal glossy black tar core with two counter-rotating supply shells
      const orbitRing = new Group();
      const armorRing = new Group();
      const outerItems: SupplyKind[] = ['jar', 'ruler', 'cardboard', 'spool', 'block', 'clothespin', 'paintpot', 'pencil'];
      for (let i = 0; i < outerItems.length; i += 1) {
        const a = (i / outerItems.length) * Math.PI * 2;
        const m = createSupplyMesh(outerItems[i], seed + i, 1.5);
        m.position.set(Math.cos(a) * 3.1, Math.sin(a * 2) * 0.85, Math.sin(a) * 3.1);
        m.rotation.set(a * 0.4, a, 0.35);
        orbitRing.add(m);
      }
      const innerItems: SupplyKind[] = ['button', 'eraser', 'spool', 'paintpot', 'block', 'clothespin'];
      for (let i = 0; i < innerItems.length; i += 1) {
        const a = (i / innerItems.length) * Math.PI * 2;
        const m = createSupplyMesh(innerItems[i], seed + i + 2, 1.35);
        m.position.set(Math.cos(a) * 2.15, Math.cos(a * 3) * 1.2, Math.sin(a) * 2.15);
        m.rotation.set(0.5, -a, 0.25);
        armorRing.add(m);
      }
      group.add(orbitRing, armorRing);
      parts.orbitRing = orbitRing;
      parts.armorRing = armorRing;
      break;
    }
  }

  const handles: EnemyVisualHandles = {
    kind,
    coreMesh,
    coreMat,
    ringMesh,
    ringMat,
    lockHalo,
    lockHaloMat,
    baseRingColor: ringColor.clone(),
    parts,
    locked: false,
    denyTimer: 0,
    hitFlash: 0,
    rescuePieces,
    supplyScale,
    colorSeed: seed,
  };

  // Scale silhouette slightly up on medium/large enemies so they pop boldly at gameplay distance
  if (kind === 'walker' || kind === 'bird' || kind === 'crawler') group.scale.setScalar(1.22);
  else if (kind === 'tower' || kind === 'spill-core' || kind === 'spill-heart') group.scale.setScalar(1.3);

  group.userData.enemyHandles = handles;
  group.userData.accent = ringColor.clone();
  return group;
}

export function setGlueEnemyLocked(group: Group, locked: boolean, lockCount = 1) {
  const handles = group.userData.enemyHandles as EnemyVisualHandles | undefined;
  if (!handles) return;
  handles.locked = locked;
  if (locked) {
    const col = lockCount > 1 ? LOCK_MINT : LOCK_GOLD;
    handles.ringMat.color.copy(hdr(col, 1.55));
    handles.coreMat.emissive.copy(col).multiplyScalar(0.35);
    handles.lockHalo.visible = true;
    handles.lockHaloMat.color.copy(hdr(col, 1.65));
    handles.lockHaloMat.opacity = 0.92;
  } else {
    handles.ringMat.color.copy(handles.baseRingColor);
    handles.coreMat.emissive.setHex(0x1f0b24);
    handles.lockHalo.visible = false;
    handles.lockHaloMat.opacity = 0;
  }
}

export function setGlueEnemyDenied(group: Group) {
  const handles = group.userData.enemyHandles as EnemyVisualHandles | undefined;
  if (!handles) return;
  handles.denyTimer = 0.36;
  handles.ringMat.color.copy(hdr(DENY_CRIMSON, 1.6));
  handles.coreMat.emissive.copy(DENY_CRIMSON).multiplyScalar(0.55);
}

export function flashGlueEnemyHit(group: Group) {
  const handles = group.userData.enemyHandles as EnemyVisualHandles | undefined;
  if (!handles) return;
  handles.hitFlash = 0.22;
  handles.coreMat.emissive.copy(LOCK_GOLD).multiplyScalar(0.85);
}

export function animateGlueEnemy(group: Group, age: number, dt: number, beatPulse: number) {
  const handles = group.userData.enemyHandles as EnemyVisualHandles | undefined;
  if (!handles) return;

  // Core pulse & ring spin
  const pulse = 1 + beatPulse * 0.1 + Math.sin(age * 6.5) * 0.04;
  handles.ringMesh.rotation.z += dt * (handles.locked ? 4.8 : 1.8);
  handles.ringMesh.rotation.x = Math.sin(age * 2.4) * 0.45;
  if (handles.lockHalo.visible) {
    handles.lockHalo.rotation.z -= dt * 5.2;
    handles.lockHalo.rotation.y += dt * 3.1;
    const haloScale = (handles.kind === 'spill-heart' ? 2.75 : handles.kind === 'spill-core' ? 1.85 : 1) * (1.02 + Math.sin(age * 16) * 0.08);
    handles.lockHalo.scale.setScalar(haloScale);
  }
  handles.coreMesh.rotation.y += dt * 0.9;
  handles.coreMesh.scale.setScalar((handles.kind === 'spill-heart' ? 2.75 : handles.kind === 'spill-core' ? 1.85 : handles.kind === 'tower' ? 1.38 : handles.kind === 'crawler' ? 1.08 : 0.85) * pulse);

  // Per-kind articulation
  const { parts } = handles;
  if (parts.leftWing && parts.rightWing) {
    const flap = Math.sin(age * 11.5) * 0.68;
    parts.leftWing.rotation.z = flap;
    parts.rightWing.rotation.z = -flap;
  }
  if (parts.beakTop) {
    parts.beakTop.rotation.x = Math.abs(Math.sin(age * 7.2)) * 0.25;
  }
  if (parts.legs) {
    const freq = handles.kind === 'beetle' ? 16 : handles.kind === 'walker' ? 7.5 : 10;
    for (let i = 0; i < parts.legs.length; i += 1) {
      const phase = i * 1.4;
      parts.legs[i].rotation.x = Math.sin(age * freq + phase) * 0.42;
    }
  }
  if (parts.orbitRing) {
    parts.orbitRing.rotation.y += dt * (handles.kind === 'spill-heart' ? 0.95 : 1.45);
    parts.orbitRing.rotation.x = Math.sin(age * 1.3) * 0.24;
  }
  if (parts.armorRing) {
    parts.armorRing.rotation.y -= dt * 1.35;
    parts.armorRing.rotation.z = Math.cos(age * 1.7) * 0.18;
  }

  // Decay hit/deny flashes cleanly
  if (handles.hitFlash > 0) {
    handles.hitFlash = Math.max(0, handles.hitFlash - dt);
    if (handles.hitFlash === 0 && !handles.locked) {
      handles.coreMat.emissive.setHex(0x1f0b24);
    }
  }
  if (handles.denyTimer > 0) {
    handles.denyTimer = Math.max(0, handles.denyTimer - dt);
    if (handles.denyTimer === 0) {
      setGlueEnemyLocked(group, handles.locked);
    }
  }
}

export function disposeGlueEnemyMaterials(group: Group) {
  const handles = group.userData.enemyHandles as EnemyVisualHandles | undefined;
  if (!handles) return;
  handles.coreMat.dispose();
  handles.ringMat.dispose();
  handles.lockHaloMat.dispose();
}
