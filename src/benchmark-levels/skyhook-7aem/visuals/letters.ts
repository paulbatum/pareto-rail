import {
  BoxGeometry,
  BufferGeometry,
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
import {
  CARBON_DARK,
  CERAMIC_WHITE,
  GUNMETAL,
  HAZARD_ORANGE,
  hdr,
  SIGNAL_RED,
  TUNGSTEN_WHITE,
} from './palette';

// Utilitarian aerospace stencil placard letters:
// Matte ceramic-white 5x7 tile blocks riveted to a dark gunmetal backing frame
// with crisp hazard-orange accent trim. Fully legible at zero bloom against
// storm grey, sunlit blue, or deep space black.

const CELL = 0.34;
const cellBox = new BoxGeometry(0.28, 0.28, 0.14);
const cellEdgeProto = new EdgesGeometry(cellBox);
const backingBox = new BoxGeometry(5 * CELL + 0.36, 7 * CELL + 0.36, 0.08);
const backingEdgeProto = new EdgesGeometry(backingBox);

type CachedLetterGeo = {
  tiles: BufferGeometry;
  tileEdges: BufferGeometry;
  shardDirs: Vector3[];
};

const letterCache = new Map<string, CachedLetterGeo>();

function getLetterGeometries(char: string): CachedLetterGeo {
  const key = (char.toUpperCase()[0] ?? 'I');
  const existing = letterCache.get(key);
  if (existing) return existing;

  const cells = glyphOnCells(key);
  const fills: BufferGeometry[] = [];
  const edges: BufferGeometry[] = [];
  const shardDirs: Vector3[] = [];
  const width = 4 * CELL;
  const height = 6 * CELL;

  for (const { x, y } of cells) {
    const offset = new Vector3(x * CELL - width / 2, height / 2 - y * CELL, 0.08);
    const matrix = new Matrix4().makeTranslation(offset.x, offset.y, offset.z);
    fills.push(cellBox.clone().applyMatrix4(matrix));
    edges.push(cellEdgeProto.clone().applyMatrix4(matrix));
    shardDirs.push(offset.lengthSq() > 0.001 ? offset.clone().normalize() : new Vector3(0, 0, 1));
  }

  const mergedTiles = mergeGeometries(fills.length ? fills : [cellBox.clone()]);
  const mergedEdges = mergeGeometries(edges.length ? edges : [cellEdgeProto.clone()]);
  for (const g of fills) g.dispose();
  for (const g of edges) g.dispose();

  const cached: CachedLetterGeo = { tiles: mergedTiles, tileEdges: mergedEdges, shardDirs };
  letterCache.set(key, cached);
  return cached;
}

export function createLetterMesh(char: string): Group {
  const geo = getLetterGeometries(char);
  const group = new Group();

  // Dark gunmetal backing plate ensures high contrast even against bright clouds/sky.
  const backMat = new MeshBasicMaterial({ color: CARBON_DARK.clone() });
  const backMesh = new Mesh(backingBox, backMat);
  backMesh.position.z = -0.02;

  const frameMat = new LineBasicMaterial({ color: HAZARD_ORANGE.clone() });
  const frameLines = new LineSegments(backingEdgeProto, frameMat);
  frameLines.position.z = -0.02;

  const tileMat = new MeshBasicMaterial({ color: CERAMIC_WHITE.clone() });
  const tileMesh = new Mesh(geo.tiles, tileMat);

  const edgeMat = new LineBasicMaterial({ color: GUNMETAL.clone() });
  const edgeLines = new LineSegments(geo.tileEdges, edgeMat);

  group.add(backMesh, frameLines, tileMesh, edgeLines);
  group.userData.isLetter = true;
  group.userData.letter = char.toUpperCase();
  group.userData.shardDirs = geo.shardDirs;
  group.userData.letterMaterials = { backMat, frameMat, tileMat, edgeMat };
  return group;
}

export function setLetterLocked(group: Group, locked: boolean) {
  const mats = group.userData.letterMaterials as
    | { backMat: MeshBasicMaterial; frameMat: LineBasicMaterial; tileMat: MeshBasicMaterial; edgeMat: LineBasicMaterial }
    | undefined;
  if (!mats) return;
  if (locked) {
    mats.tileMat.color.copy(hdr(TUNGSTEN_WHITE, 1.45));
    mats.frameMat.color.copy(hdr(HAZARD_ORANGE, 1.7));
    mats.edgeMat.color.copy(HAZARD_ORANGE);
    mats.backMat.color.setHex(0x2d1a10);
  } else {
    mats.tileMat.color.copy(CERAMIC_WHITE);
    mats.frameMat.color.copy(HAZARD_ORANGE);
    mats.edgeMat.color.copy(GUNMETAL);
    mats.backMat.color.copy(CARBON_DARK);
  }
}

export function setLetterDenied(group: Group, denied: boolean) {
  const mats = group.userData.letterMaterials as
    | { backMat: MeshBasicMaterial; frameMat: LineBasicMaterial; tileMat: MeshBasicMaterial; edgeMat: LineBasicMaterial }
    | undefined;
  if (!mats) return;
  if (denied) {
    mats.tileMat.color.copy(hdr(SIGNAL_RED, 1.45));
    mats.frameMat.color.copy(hdr(SIGNAL_RED, 1.7));
    mats.backMat.color.setHex(0x3a0c0a);
  } else {
    setLetterLocked(group, group.userData.locked === true);
  }
}
