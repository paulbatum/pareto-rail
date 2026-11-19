import {
  CatmullRomCurve3,
  Color,
  ConeGeometry,
  DodecahedronGeometry,
  DoubleSide,
  Group,
  IcosahedronGeometry,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OctahedronGeometry,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector3,
  type Object3D,
} from 'three';
import { createAdditiveBasicMaterial } from '../../../engine/visual-kit';

// Sickly violet / bruised indigo / toxic magenta parasite palette — the one sour
// note against the clear blue-green water and green-gold jellyfish, designed for
// bold silhouette & color contrast even with bloom at zero.
const VIOLET_SHELL = 0x320a50;
const VIOLET_EMISSIVE = 0x561088;
const VIOLET_SAC = 0xb938ff;
const VIOLET_HOT = 0xff36c8;
const VIOLET_SPINE = 0xe8c4ff;
const LOCK_GOLD = 0xffe464;
const LOCK_EMERALD = 0x52ffbb;
const DENY_CRIMSON = 0xff2858;

// Shared read-only geometries to keep memory and allocation budgets tight.
const GEO = {
  clingerBody: new DodecahedronGeometry(0.92, 0),
  clingerSac: new SphereGeometry(0.68, 10, 8),
  clingerClaw: new ConeGeometry(0.18, 1.05, 5),
  clingerEye: new SphereGeometry(0.16, 6, 5),

  lasherHead: new OctahedronGeometry(0.88, 0),
  lasherSegment: new OctahedronGeometry(0.58, 0),
  lasherFin: new ConeGeometry(0.18, 0.95, 4),

  sacCore: new IcosahedronGeometry(1.38, 1),
  sacRib: new TorusGeometry(1.52, 0.14, 6, 18, Math.PI * 1.15),
  sacPustule: new SphereGeometry(0.42, 8, 6),

  sporeCore: new OctahedronGeometry(0.46, 0),
  sporeBarb: new ConeGeometry(0.11, 0.78, 4),
  sporeRing: new TorusGeometry(0.76, 0.055, 6, 20),

  broodBody: new ConeGeometry(0.56, 1.55, 5),
  broodWing: new ConeGeometry(0.42, 1.65, 4),
  broodTail: new ConeGeometry(0.14, 1.15, 4),

  parentHeart: new IcosahedronGeometry(2.15, 1),
  parentFang: new ConeGeometry(0.32, 1.25, 5),
  parentPetal: new ConeGeometry(1.45, 3.3, 5),
  parentAura: new TorusGeometry(3.5, 0.16, 8, 28),

  lockRing: new TorusGeometry(1.45, 0.085, 6, 24),
  lockFin: new ConeGeometry(0.22, 0.56, 4),
};

function makeRootCurveGeometry(index: number) {
  const angle = (index / 6) * Math.PI * 2 + 0.22;
  const dirX = Math.cos(angle);
  const dirY = Math.sin(angle);
  const pts = [
    new Vector3(dirX * 1.8, dirY * 1.6, -0.4),
    new Vector3(dirX * 3.8, dirY * 3.2 + 0.6, -2.0),
    new Vector3(dirX * 5.6, dirY * 4.5 + 1.5, -4.4),
    new Vector3(dirX * 7.2, dirY * 5.6 + 2.4, -6.5),
  ];
  return new TubeGeometry(new CatmullRomCurve3(pts), 10, 0.28, 5, false);
}

const PARENT_ROOT_GEOS = Array.from({ length: 6 }, (_, i) => makeRootCurveGeometry(i));

export function createParasiteMesh(kind: string): Group {
  switch (kind) {
    case 'clinger':
      return createClingerMesh();
    case 'lasher':
      return createLasherMesh();
    case 'broodsac':
      return createBroodsacMesh();
    case 'spore':
      return createSporeMesh();
    case 'broodling':
      return createBroodlingMesh();
    case 'parent-core':
      return createParentCoreMesh();
    default:
      return createClingerMesh();
  }
}

function createClingerMesh(): Group {
  const group = new Group();
  const shellMat = new MeshStandardMaterial({
    color: VIOLET_SHELL,
    emissive: VIOLET_EMISSIVE,
    emissiveIntensity: 0.7,
    roughness: 0.42,
    flatShading: true,
  });
  const sacMat = new MeshBasicMaterial({ color: VIOLET_SAC });
  const spineMat = new MeshBasicMaterial({ color: VIOLET_SPINE });
  const eyeMat = new MeshBasicMaterial({ color: VIOLET_HOT });

  const body = new Mesh(GEO.clingerBody, shellMat);
  body.scale.set(1.15, 0.85, 0.95);
  group.add(body);

  const sac = new Mesh(GEO.clingerSac, sacMat);
  sac.position.set(0, 0.24, -0.25);
  sac.scale.set(1.05, 0.9, 1.15);
  group.add(sac);

  // 4 articulated gripping claws that latch onto tentacles and flare open on detach.
  const claws: Object3D[] = [];
  for (let i = 0; i < 4; i += 1) {
    const side = i < 2 ? -1 : 1;
    const row = i % 2 === 0 ? 1 : -1;
    const clawPivot = new Group();
    clawPivot.position.set(side * 0.72, row * 0.36, 0.2);
    const claw = new Mesh(GEO.clingerClaw, spineMat);
    claw.rotation.z = side * -1.05;
    claw.rotation.x = 0.45;
    claw.position.set(side * 0.42, row * 0.14, 0.24);
    clawPivot.add(claw);
    group.add(clawPivot);
    claws.push(clawPivot);
  }

  for (const sx of [-0.34, 0.34]) {
    const eye = new Mesh(GEO.clingerEye, eyeMat);
    eye.position.set(sx, 0.12, 0.78);
    group.add(eye);
  }

  group.userData = {
    kind: 'clinger',
    claws,
    sac,
    primaryMat: sacMat,
    baseColor: VIOLET_SAC,
    haloScale: 1.12,
  };
  return group;
}

function createLasherMesh(): Group {
  const group = new Group();
  const headMat = new MeshStandardMaterial({
    color: 0x450d6e,
    emissive: 0x7b1cb8,
    emissiveIntensity: 0.78,
    roughness: 0.35,
    flatShading: true,
  });
  const glowMat = new MeshBasicMaterial({ color: VIOLET_HOT });
  const spineMat = new MeshBasicMaterial({ color: VIOLET_SPINE });

  const segments: Object3D[] = [];

  // Head segment with twin pale-lavender mandibles
  const head = new Group();
  const skull = new Mesh(GEO.lasherHead, headMat);
  skull.scale.set(1.1, 0.78, 1.2);
  head.add(skull);

  const maw = new Mesh(GEO.clingerEye, glowMat);
  maw.scale.setScalar(1.9);
  maw.position.z = 0.62;
  head.add(maw);

  for (const sx of [-1, 1]) {
    const tusk = new Mesh(GEO.lasherFin, spineMat);
    tusk.position.set(sx * 0.56, 0.06, 0.45);
    tusk.rotation.z = sx * -0.85;
    tusk.rotation.x = 0.4;
    head.add(tusk);
  }
  group.add(head);
  segments.push(head);

  // 5 trailing undulating body segments
  for (let i = 1; i <= 5; i += 1) {
    const seg = new Group();
    const scale = MathUtils.lerp(0.95, 0.42, i / 5);
    const body = new Mesh(GEO.lasherSegment, i % 2 === 1 ? headMat : glowMat);
    body.scale.set(scale * 1.05, scale * 0.85, scale * 1.25);
    seg.add(body);

    const fin = new Mesh(GEO.lasherFin, spineMat);
    fin.scale.setScalar(scale * 0.85);
    fin.position.y = scale * 0.62;
    seg.add(fin);

    seg.position.set(0, 0, -i * 0.74);
    group.add(seg);
    segments.push(seg);
  }

  group.userData = {
    kind: 'lasher',
    segments,
    primaryMat: glowMat,
    baseColor: VIOLET_HOT,
    haloScale: 1.25,
  };
  return group;
}

function createBroodsacMesh(): Group {
  const group = new Group();
  const shellMat = new MeshStandardMaterial({
    color: 0x2a0846,
    emissive: 0x611494,
    emissiveIntensity: 0.75,
    roughness: 0.4,
    flatShading: true,
  });
  const ribMat = new MeshStandardMaterial({
    color: 0x5c188a,
    emissive: 0x8926cc,
    emissiveIntensity: 0.6,
    roughness: 0.35,
  });
  const pustuleMat = new MeshBasicMaterial({ color: VIOLET_HOT });

  const core = new Mesh(GEO.sacCore, shellMat);
  group.add(core);

  const ribs: Object3D[] = [];
  for (let i = 0; i < 3; i += 1) {
    const rib = new Mesh(GEO.sacRib, ribMat);
    rib.rotation.set(i * 1.05, i * 0.8, i * 1.2);
    group.add(rib);
    ribs.push(rib);
  }

  const pustules: Object3D[] = [];
  for (let i = 0; i < 3; i += 1) {
    const angle = (i / 3) * Math.PI * 2;
    const p = new Mesh(GEO.sacPustule, pustuleMat);
    p.position.set(Math.cos(angle) * 1.15, Math.sin(angle) * 1.15, 0.72);
    group.add(p);
    pustules.push(p);
  }

  group.userData = {
    kind: 'broodsac',
    core,
    ribs,
    pustules,
    primaryMat: pustuleMat,
    baseColor: VIOLET_HOT,
    haloScale: 1.55,
  };
  return group;
}

function createSporeMesh(): Group {
  const group = new Group();
  const coreMat = new MeshBasicMaterial({ color: 0xff3ee0 });
  const barbMat = new MeshBasicMaterial({ color: 0xffe4ff });
  const ringMat = new MeshBasicMaterial({ color: 0xff2878, side: DoubleSide });

  group.add(new Mesh(GEO.sporeCore, coreMat));
  const dirs = [
    [1, 0, 0], [-1, 0, 0],
    [0, 1, 0], [0, -1, 0],
    [0, 0, 1], [0, 0, -1],
  ];
  for (const [dx, dy, dz] of dirs) {
    const barb = new Mesh(GEO.sporeBarb, barbMat);
    barb.position.set(dx * 0.56, dy * 0.56, dz * 0.56);
    if (dx !== 0) barb.rotation.z = -dx * Math.PI * 0.5;
    else if (dy < 0) barb.rotation.z = Math.PI;
    else if (dz !== 0) barb.rotation.x = dz * Math.PI * 0.5;
    group.add(barb);
  }

  const warningRing = new Mesh(GEO.sporeRing, ringMat);
  group.add(warningRing);

  group.userData = {
    kind: 'spore',
    warningRing,
    primaryMat: coreMat,
    baseColor: 0xff3ee0,
    haloScale: 0.9,
  };
  return group;
}

function createBroodlingMesh(): Group {
  const group = new Group();
  const bodyMat = new MeshStandardMaterial({
    color: 0x3c0c60,
    emissive: 0x861fd4,
    emissiveIntensity: 0.8,
    roughness: 0.32,
    flatShading: true,
  });
  const wingMat = new MeshBasicMaterial({ color: 0xd04aff, side: DoubleSide });
  const edgeMat = new MeshBasicMaterial({ color: VIOLET_HOT });

  const body = new Mesh(GEO.broodBody, bodyMat);
  body.rotation.x = Math.PI * 0.5;
  group.add(body);

  const wings: Object3D[] = [];
  for (const sx of [-1, 1]) {
    const wingPivot = new Group();
    wingPivot.position.set(sx * 0.25, 0.08, 0.1);
    const wing = new Mesh(GEO.broodWing, wingMat);
    wing.scale.set(0.35, 1.0, 1.35);
    wing.rotation.z = sx * -1.35;
    wing.position.set(sx * 0.72, 0.12, -0.1);
    wingPivot.add(wing);

    const tip = new Mesh(GEO.clingerEye, edgeMat);
    tip.position.set(sx * 1.28, 0.18, -0.15);
    wingPivot.add(tip);

    group.add(wingPivot);
    wings.push(wingPivot);
  }

  const tail = new Mesh(GEO.broodTail, edgeMat);
  tail.rotation.x = -Math.PI * 0.5;
  tail.position.z = -1.05;
  group.add(tail);

  group.userData = {
    kind: 'broodling',
    wings,
    primaryMat: wingMat,
    baseColor: 0xd04aff,
    haloScale: 1.35,
    baseScale: 1.35,
  };
  group.scale.setScalar(1.35);
  return group;
}

function createParentCoreMesh(): Group {
  const group = new Group();
  const heartMat = new MeshBasicMaterial({ color: 0xff34c8 });
  const petalMat = new MeshStandardMaterial({
    color: 0x2b0748,
    emissive: 0x6c14a8,
    emissiveIntensity: 0.85,
    roughness: 0.36,
    flatShading: true,
  });
  const rootMat = new MeshStandardMaterial({
    color: 0x420c66,
    emissive: 0x861ecc,
    emissiveIntensity: 0.65,
    roughness: 0.45,
  });
  const fangMat = new MeshBasicMaterial({ color: VIOLET_SPINE });
  const auraMat = createAdditiveBasicMaterial({ color: 0xff38c8, opacity: 0.55 });

  // Pulsing exposed heart-maw
  const heart = new Mesh(GEO.parentHeart, heartMat);
  group.add(heart);

  // 6 inward-curving fangs around the maw
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * Math.PI * 2;
    const fang = new Mesh(GEO.parentFang, fangMat);
    fang.position.set(Math.cos(a) * 1.75, Math.sin(a) * 1.75, 1.35);
    fang.rotation.z = a + Math.PI * 0.5;
    fang.rotation.x = 0.45;
    group.add(fang);
  }

  // 6 armored carapace petals that peel open when webbing dies back!
  const petals: Object3D[] = [];
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * Math.PI * 2;
    const pivot = new Group();
    pivot.rotation.z = a;
    const petal = new Mesh(GEO.parentPetal, petalMat);
    petal.scale.set(0.95, 1.0, 0.36);
    petal.position.set(0, 2.05, 1.15);
    petal.rotation.x = -0.35;
    pivot.add(petal);
    group.add(pivot);
    petals.push(pivot);
  }

  // 6 gnarled parasitic root-tendrils burrowing back into the jellyfish crown!
  const roots: Object3D[] = [];
  for (let i = 0; i < 6; i += 1) {
    const root = new Mesh(PARENT_ROOT_GEOS[i], rootMat);
    group.add(root);
    roots.push(root);
  }

  const exposedAura = new Mesh(GEO.parentAura, auraMat);
  exposedAura.visible = false;
  group.add(exposedAura);

  group.userData = {
    kind: 'parent-core',
    heart,
    petals,
    roots,
    exposedAura,
    primaryMat: heartMat,
    baseColor: 0xff34c8,
    haloScale: 3.1,
    openProgress: 0,
  };
  group.scale.setScalar(1.24);
  return group;
}

export function createLockHalo(scale = 1): Group {
  const halo = new Group();
  halo.userData.raildIgnoreOcclusion = true;

  const ringMat = new MeshBasicMaterial({ color: LOCK_GOLD, side: DoubleSide });
  const finMat = new MeshBasicMaterial({ color: LOCK_EMERALD });

  const ring = new Mesh(GEO.lockRing, ringMat);
  halo.add(ring);

  for (let i = 0; i < 3; i += 1) {
    const a = (i / 3) * Math.PI * 2;
    const fin = new Mesh(GEO.lockFin, finMat);
    fin.position.set(Math.cos(a) * 1.72, Math.sin(a) * 1.72, 0);
    fin.rotation.z = a + Math.PI * 0.5;
    halo.add(fin);
  }

  halo.scale.setScalar(scale);
  return halo;
}

const TEMP_COLOR = new Color();

export function animateParasiteMesh(mesh: Object3D, dt: number, elapsed: number) {
  const ud = mesh.userData;
  const kind = ud.kind as string | undefined;

  // Decay denial flash smoothly back to base color.
  const restScale = (ud.baseScale as number | undefined) ?? 1;
  if (typeof ud.denyFlash === 'number' && ud.denyFlash > 0) {
    ud.denyFlash = Math.max(0, ud.denyFlash - dt * 3.8);
    const primaryMat = ud.primaryMat as MeshBasicMaterial | undefined;
    if (primaryMat && typeof ud.baseColor === 'number') {
      TEMP_COLOR.setHex(ud.baseColor).lerp(new Color(DENY_CRIMSON), ud.denyFlash);
      primaryMat.color.copy(TEMP_COLOR);
    }
    const recoil = restScale * (1 - Math.sin(ud.denyFlash * Math.PI) * 0.22);
    mesh.scale.setScalar(recoil);
  } else if (kind !== 'parent-core') {
    mesh.scale.setScalar(restScale);
  }

  const phase = (ud.animPhase as number | undefined) ?? elapsed * 5;

  if (kind === 'clinger') {
    const claws = ud.claws as Object3D[] | undefined;
    const detached = Boolean(ud.detached);
    const sac = ud.sac as Object3D | undefined;
    if (sac) sac.scale.setScalar(1 + Math.sin(phase * 1.3) * 0.12);
    if (claws) {
      const spread = detached ? 0.52 : 0.1;
      for (let i = 0; i < claws.length; i += 1) {
        const side = i < 2 ? -1 : 1;
        claws[i].rotation.z = side * (spread + Math.sin(phase * 1.8 + i) * 0.16);
      }
    }
    return;
  }

  if (kind === 'lasher') {
    const segments = ud.segments as Object3D[] | undefined;
    if (segments) {
      for (let i = 1; i < segments.length; i += 1) {
        segments[i].position.x = Math.sin(phase - i * 0.72) * (0.28 + i * 0.14);
        segments[i].position.y = Math.cos(phase * 0.85 - i * 0.65) * (0.18 + i * 0.08);
      }
    }
    return;
  }

  if (kind === 'broodsac') {
    const ribs = ud.ribs as Object3D[] | undefined;
    const pustules = ud.pustules as Object3D[] | undefined;
    const damaged = Boolean(ud.damaged);
    const swell = (ud.swell as number | undefined) ?? 0;
    if (ribs) {
      for (let i = 0; i < ribs.length; i += 1) {
        ribs[i].rotation.z += dt * (damaged ? 1.8 : 0.6) * (i % 2 === 0 ? 1 : -1);
        ribs[i].scale.setScalar(damaged ? 1.18 : 1.0);
      }
    }
    if (pustules) {
      const s = 1 + swell * 0.25 + (damaged ? 0.2 : 0);
      for (const p of pustules) p.scale.setScalar(s);
    }
    return;
  }

  if (kind === 'spore') {
    const ring = ud.warningRing as Object3D | undefined;
    if (ring) {
      const pulse = 1 + Math.sin(elapsed * 16) * (ud.braking ? 0.35 : 0.16);
      ring.scale.setScalar(pulse);
    }
    return;
  }

  if (kind === 'broodling') {
    const wings = ud.wings as Object3D[] | undefined;
    if (wings && wings.length === 2) {
      const flap = Math.sin(phase * 2.2) * 0.42;
      wings[0].rotation.y = flap;
      wings[1].rotation.y = -flap;
    }
    return;
  }

  if (kind === 'parent-core') {
    const exposed = Boolean(ud.exposed);
    const stageIndex = (ud.stageIndex as number | undefined) ?? 0;
    const damageRatio = (ud.damageRatio as number | undefined) ?? 0;
    const petals = ud.petals as Object3D[] | undefined;
    const roots = ud.roots as Object3D[] | undefined;
    const heart = ud.heart as Object3D | undefined;
    const aura = ud.exposedAura as Object3D | undefined;

    ud.openProgress = MathUtils.lerp(
      (ud.openProgress as number | undefined) ?? 0,
      exposed ? 1 : 0,
      Math.min(1, dt * 3.2),
    );
    const open = ud.openProgress as number;

    if (heart) {
      const beat = 1 + Math.sin(elapsed * (exposed ? 9.5 : 4.2)) * (0.09 + damageRatio * 0.1);
      heart.scale.setScalar(beat);
    }
    if (petals) {
      for (let i = 0; i < petals.length; i += 1) {
        const petal = petals[i].children[0];
        if (!petal) continue;
        // Stage 1 break rips off every other armor petal!
        const ripped = stageIndex >= 1 && i % 2 === 1;
        petal.visible = !ripped;
        petal.rotation.x = MathUtils.lerp(-0.35, -1.18, open);
        petal.position.y = MathUtils.lerp(2.05, 2.85, open);
      }
    }
    if (roots) {
      for (let i = 0; i < roots.length; i += 1) {
        // Stage 1 break snaps half the burrowed root-tendrils free!
        const snapped = stageIndex >= 1 && i % 2 === 0;
        roots[i].visible = !snapped;
      }
    }
    if (aura) {
      aura.visible = exposed;
      if (exposed) {
        aura.rotation.z = elapsed * 1.4;
        aura.scale.setScalar(1 + Math.sin(elapsed * 7) * 0.08);
      }
    }
  }
}
