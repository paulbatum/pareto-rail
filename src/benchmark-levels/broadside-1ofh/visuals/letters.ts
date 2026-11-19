import {
  BoxGeometry,
  BufferGeometry,
  Color,
  EdgesGeometry,
  Group,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { glyphOnCells } from '../../../engine/glyphs';
import { additiveMaterialParameters } from '../../../engine/visual-kit';
import { CYAN, CYAN_BRIGHT, DENY_CRIMSON, FRIENDLY_KEEL, hdr, ICE_WHITE, MOLTEN_GOLD } from './palette';

const CELL = 0.34;
const cellGeo = new BoxGeometry(0.28, 0.28, 0.16);
const frameGeo = new BoxGeometry(2.15, 2.88, 0.08);
const frameEdgeGeo = new EdgesGeometry(frameGeo);

export type LetterMaterials = {
  fillMat: MeshBasicMaterial;
  edgeMat: LineBasicMaterial;
  frameMat: MeshBasicMaterial;
  frameEdgeMat: LineBasicMaterial;
  deniedUntil: number;
};

// Naval flight-deck holo-stencil glyphs: dark armored plaque backing + solid
// ice-white/cyan 5x7 beacon pips + bright outer frame. Fully legible against
// the magenta-and-gold nebula even with bloom set to zero.
export function createLetterMesh(char: string): Group {
  const upper = char.toUpperCase();
  const group = new Group();
  const cells = glyphOnCells(upper);

  const fills: BufferGeometry[] = [];
  const edges: BufferGeometry[] = [];
  const width = 4 * CELL;
  const height = 6 * CELL;
  const shardSpecs: Array<{ direction: Vector3; color: Color; size: number }> = [];

  for (const { x, y } of cells) {
    const offset = new Vector3(x * CELL - width / 2, height / 2 - y * CELL, 0.07);
    const matrix = new Matrix4().makeTranslation(offset.x, offset.y, offset.z);
    fills.push(cellGeo.clone().applyMatrix4(matrix));
    edges.push(new EdgesGeometry(cellGeo).applyMatrix4(matrix));
    const dir = offset.lengthSq() > 0.0001 ? offset.clone().normalize() : new Vector3(0, 0, 1);
    shardSpecs.push({ direction: dir, color: CYAN.clone(), size: 0.28 });
  }

  // Dark naval plaque backing gives rock-solid contrast at bloom = 0 and over bright nebula
  const frameMat = new MeshBasicMaterial({
    color: 0x0b1522,
    transparent: true,
    opacity: 0.88,
  });
  const frameMesh = new Mesh(frameGeo, frameMat);
  frameMesh.position.z = -0.05;

  const frameEdgeMat = new LineBasicMaterial(
    additiveMaterialParameters({ color: hdr(CYAN, 1.05), opacity: 0.85 }),
  );
  const frameEdges = new LineSegments(frameEdgeGeo, frameEdgeMat);
  frameEdges.position.z = -0.05;

  const fillMat = new MeshBasicMaterial({ color: hdr(ICE_WHITE, 1.35) });
  const edgeMat = new LineBasicMaterial(
    additiveMaterialParameters({ color: hdr(CYAN_BRIGHT, 1.45), opacity: 0.95 }),
  );

  const mergedFill = fills.length > 0 ? mergeGeometries(fills, false) : cellGeo.clone();
  const mergedEdges = edges.length > 0 ? mergeGeometries(edges, false) : new EdgesGeometry(cellGeo);

  const fillMesh = new Mesh(mergedFill, fillMat);
  const edgeLines = new LineSegments(mergedEdges, edgeMat);
  group.add(frameMesh, frameEdges, fillMesh, edgeLines);

  for (const g of fills) g.dispose();
  for (const g of edges) g.dispose();

  const letterMaterials: LetterMaterials = {
    fillMat,
    edgeMat,
    frameMat,
    frameEdgeMat,
    deniedUntil: 0,
  };

  group.userData.isLetter = true;
  group.userData.letter = upper;
  group.userData.shardSpecs = shardSpecs;
  group.userData.accent = CYAN.clone();
  group.userData.letterMaterials = letterMaterials;
  return group;
}

export function setLetterLocked(group: Group, locked: boolean) {
  const mats = group.userData.letterMaterials as LetterMaterials | undefined;
  if (!mats) return;
  if (locked) {
    mats.fillMat.color.copy(hdr(MOLTEN_GOLD, 1.65));
    mats.edgeMat.color.copy(hdr(ICE_WHITE, 1.7));
    mats.frameEdgeMat.color.copy(hdr(MOLTEN_GOLD, 1.55));
    mats.frameMat.color.setHex(0x3a2612);
  } else {
    mats.fillMat.color.copy(hdr(ICE_WHITE, 1.35));
    mats.edgeMat.color.copy(hdr(CYAN_BRIGHT, 1.45));
    mats.frameEdgeMat.color.copy(hdr(CYAN, 1.05));
    mats.frameMat.color.copy(FRIENDLY_KEEL).multiplyScalar(0.45);
  }
}

export function setLetterDenied(group: Group) {
  const mats = group.userData.letterMaterials as LetterMaterials | undefined;
  if (!mats) return;
  mats.fillMat.color.copy(hdr(DENY_CRIMSON, 1.65));
  mats.edgeMat.color.copy(hdr(DENY_CRIMSON, 1.8));
  mats.frameEdgeMat.color.copy(hdr(DENY_CRIMSON, 1.6));
  mats.frameMat.color.setHex(0x3b0910);
  mats.deniedUntil = 0.42;
}
