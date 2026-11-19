import {
  Color,
  ConeGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  OctahedronGeometry,
  RingGeometry,
  SphereGeometry,
  TorusGeometry,
  type Object3D,
} from 'three';
import { glyphOnCells } from '../../../engine/glyphs';
import { createAdditiveBasicMaterial } from '../../../engine/visual-kit';

const GLYPH_CELL_GEO = new SphereGeometry(0.145, 7, 6);
const GLYPH_BACK_RING_GEO = new RingGeometry(1.06, 1.18, 28);
const GLYPH_INNER_RING_GEO = new TorusGeometry(1.12, 0.032, 6, 28);
const GLYPH_DISC_GEO = new RingGeometry(0.0, 1.08, 24);

const RETICLE_OUTER_GEO = new TorusGeometry(0.62, 0.032, 6, 32);
const RETICLE_INNER_GEO = new TorusGeometry(0.36, 0.022, 6, 24);
const RETICLE_PIP_GEO = new SphereGeometry(0.068, 7, 6);
const RETICLE_FIN_GEO = new ConeGeometry(0.055, 0.24, 4);

const PROJ_CORE_GEO = new ConeGeometry(0.18, 0.95, 5);
const PROJ_HALO_GEO = new OctahedronGeometry(0.24, 0);

const COLOR_GLYPH_BASE = 0xdcff78;
const COLOR_GLYPH_RING = 0x42f2c4;
const COLOR_GLYPH_LOCKED = 0xfff07a;
const COLOR_GLYPH_DENIED = 0xd23cff;

export function createStrandlineLetterMesh(character: string): Group {
  const group = new Group();
  const cells = glyphOnCells(character);

  // Subtle dark sea-glass backdrop disc ensures 100% letter readability even over
  // sunlit water shafts and with bloom at zero.
  const discMat = new MeshBasicMaterial({
    color: 0x032236,
    transparent: true,
    opacity: 0.62,
    side: DoubleSide,
    depthWrite: false,
  });
  const disc = new Mesh(GLYPH_DISC_GEO, discMat);
  disc.position.z = -0.06;
  group.add(disc);

  const cellMat = new MeshBasicMaterial({ color: COLOR_GLYPH_BASE });
  for (const cell of cells) {
    const pearl = new Mesh(GLYPH_CELL_GEO, cellMat);
    pearl.position.set((cell.x - 2) * 0.28, (3 - cell.y) * 0.28, 0.04);
    group.add(pearl);
  }

  const ringMat = new MeshBasicMaterial({ color: COLOR_GLYPH_RING, side: DoubleSide });
  const outerRing = new Mesh(GLYPH_BACK_RING_GEO, ringMat);
  group.add(outerRing);

  const wireRing = new Mesh(GLYPH_INNER_RING_GEO, ringMat);
  group.add(wireRing);

  group.userData = {
    kind: 'letter',
    cellMat,
    ringMat,
    outerRing,
    primaryMat: cellMat,
    baseColor: COLOR_GLYPH_BASE,
    haloScale: 0.96,
    locked: false,
    denyFlash: 0,
  };
  return group;
}

export function setStrandlineLetterState(mesh: Object3D, locked: boolean) {
  const ud = mesh.userData;
  ud.locked = locked;
  const cellMat = ud.cellMat as MeshBasicMaterial | undefined;
  const ringMat = ud.ringMat as MeshBasicMaterial | undefined;
  if (cellMat) cellMat.color.setHex(locked ? COLOR_GLYPH_LOCKED : COLOR_GLYPH_BASE);
  if (ringMat) ringMat.color.setHex(locked ? 0xffe45c : COLOR_GLYPH_RING);
  mesh.scale.setScalar(locked ? 1.1 : 1.0);
}

export function triggerLetterDenied(mesh: Object3D) {
  const ud = mesh.userData;
  ud.denyFlash = 1;
  const ringMat = ud.ringMat as MeshBasicMaterial | undefined;
  if (ringMat) ringMat.color.setHex(COLOR_GLYPH_DENIED);
}

const TEMP_COLOR = new Color();

export function animateLetterMesh(mesh: Object3D, dt: number) {
  const ud = mesh.userData;
  if (typeof ud.denyFlash === 'number' && ud.denyFlash > 0) {
    ud.denyFlash = Math.max(0, ud.denyFlash - dt * 3.5);
    const ringMat = ud.ringMat as MeshBasicMaterial | undefined;
    const cellMat = ud.cellMat as MeshBasicMaterial | undefined;
    if (ringMat) {
      TEMP_COLOR.setHex(COLOR_GLYPH_RING).lerp(new Color(COLOR_GLYPH_DENIED), ud.denyFlash);
      ringMat.color.copy(TEMP_COLOR);
    }
    if (cellMat) {
      TEMP_COLOR.setHex(COLOR_GLYPH_BASE).lerp(new Color(0xff52b8), ud.denyFlash);
      cellMat.color.copy(TEMP_COLOR);
    }
    mesh.scale.setScalar(1 - Math.sin(ud.denyFlash * Math.PI) * 0.2);
  }
}

export function createStrandlineReticle(): Group {
  const group = new Group();
  const outerMat = new MeshBasicMaterial({ color: 0x5effd2, side: DoubleSide });
  const innerMat = new MeshBasicMaterial({ color: 0xdcff78, side: DoubleSide });

  const outer = new Mesh(RETICLE_OUTER_GEO, outerMat);
  group.add(outer);

  const inner = new Mesh(RETICLE_INNER_GEO, innerMat);
  group.add(inner);

  // 4 delicate cardinal iris fins
  const finsGroup = new Group();
  for (let i = 0; i < 4; i += 1) {
    const a = (i / 4) * Math.PI * 2;
    const fin = new Mesh(RETICLE_FIN_GEO, outerMat);
    fin.position.set(Math.cos(a) * 0.78, Math.sin(a) * 0.78, 0);
    fin.rotation.z = a + Math.PI * 0.5;
    finsGroup.add(fin);
  }
  group.add(finsGroup);

  // 6 bioluminescent pearl pips around the rim (light up gold-emerald 1..6 as locks fill!)
  const pipMats: MeshBasicMaterial[] = [];
  const pipMeshes: Mesh[] = [];
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * Math.PI * 2 + Math.PI * 0.5;
    const mat = new MeshBasicMaterial({ color: 0x165e66 });
    const pip = new Mesh(RETICLE_PIP_GEO, mat);
    pip.position.set(Math.cos(a) * 0.62, Math.sin(a) * 0.62, 0.03);
    group.add(pip);
    pipMats.push(mat);
    pipMeshes.push(pip);
  }

  group.userData = {
    outer,
    inner,
    finsGroup,
    outerMat,
    innerMat,
    pipMats,
    pipMeshes,
    spin: 0,
  };
  return group;
}

export function updateStrandlineReticle(reticle: Object3D, active: boolean, lockCount: number) {
  const ud = reticle.userData;
  const finsGroup = ud.finsGroup as Object3D | undefined;
  const inner = ud.inner as Object3D | undefined;
  const outerMat = ud.outerMat as MeshBasicMaterial | undefined;
  const pipMats = ud.pipMats as MeshBasicMaterial[] | undefined;
  const pipMeshes = ud.pipMeshes as Mesh[] | undefined;

  const spin = ((ud.spin as number | undefined) ?? 0) + (active ? 0.045 + lockCount * 0.014 : 0.012);
  ud.spin = spin;

  if (finsGroup) finsGroup.rotation.z = spin;
  if (inner) {
    inner.rotation.z = -spin * 1.4;
    inner.scale.setScalar(active ? 0.86 + lockCount * 0.035 : 0.78);
  }
  if (outerMat) {
    outerMat.color.setHex(lockCount >= 6 ? 0xffe864 : active ? 0x86ffca : 0x4ae0c0);
  }
  if (pipMats && pipMeshes) {
    for (let i = 0; i < pipMats.length; i += 1) {
      const lit = i < lockCount;
      pipMats[i].color.setHex(lit ? (lockCount >= 6 ? 0xfff078 : 0xbaff68) : 0x14505c);
      pipMeshes[i].scale.setScalar(lit ? 1.38 : 0.8);
    }
  }

  reticle.scale.setScalar(1 + lockCount * 0.042 + (active ? 0.08 : 0));
}

export function createStrandlineProjectileMesh(): Group {
  const group = new Group();
  const coreMat = new MeshBasicMaterial({ color: 0xf4ff9c });
  const glowMat = createAdditiveBasicMaterial({ color: 0x4effc4, opacity: 0.78 });

  const dart = new Mesh(PROJ_CORE_GEO, coreMat);
  dart.rotation.x = Math.PI * 0.5;
  group.add(dart);

  const halo = new Mesh(PROJ_HALO_GEO, glowMat);
  halo.scale.set(1.15, 1.15, 2.2);
  group.add(halo);

  return group;
}
