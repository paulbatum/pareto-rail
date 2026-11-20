import { BoxGeometry, BufferGeometry, Color, Group, Mesh, MeshBasicMaterial } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { glyphRows } from '../../../engine/glyphs';

// Leaf: start / replay letters as flip-dot signage — a carbon plate, a 5×7
// field of square tiles, a hazard strip along the foot. The kind of sign
// bolted beside an airlock. Tiles are opaque, so the word reads with bloom off.

export type LetterColors = {
  plate: Color;
  frame: Color;
  tileOff: Color;
  tileOn: Color;
  hazard: Color;
};

const PITCH = 0.3;
const TILE = 0.235;

function merged(parts: BufferGeometry[]) {
  const geometry = mergeGeometries(parts, false);
  for (const part of parts) part.dispose();
  return geometry;
}

export function createLetterMesh(character: string, colors: LetterColors) {
  const group = new Group();
  const rows = glyphRows(character) ?? glyphRows('E')!;
  const on: BufferGeometry[] = [];
  const off: BufferGeometry[] = [];
  for (let y = 0; y < rows.length; y += 1) {
    for (let x = 0; x < rows[y].length; x += 1) {
      const lit = rows[y][x] === '1';
      const tile = new BoxGeometry(lit ? TILE : TILE * 0.5, lit ? TILE : TILE * 0.5, lit ? 0.1 : 0.04);
      tile.translate((x - 2) * PITCH, (3 - y) * PITCH + 0.1, lit ? 0.07 : 0.04);
      (lit ? on : off).push(tile);
    }
  }

  const plate = new Mesh(new BoxGeometry(1.86, 2.62, 0.06), new MeshBasicMaterial({ color: colors.plate }));
  const frameMaterial = new MeshBasicMaterial({ color: colors.frame });
  const frame = new Mesh(
    merged([
      new BoxGeometry(1.96, 0.06, 0.1).translate(0, 1.33, 0),
      new BoxGeometry(1.96, 0.06, 0.1).translate(0, -1.33, 0),
      new BoxGeometry(0.06, 2.72, 0.1).translate(-0.95, 0, 0),
      new BoxGeometry(0.06, 2.72, 0.1).translate(0.95, 0, 0),
    ]),
    frameMaterial,
  );
  // Hazard strip: orange blocks along the foot of the plate.
  const hazard = new Mesh(
    merged([-0.72, -0.36, 0, 0.36, 0.72].map((x) => new BoxGeometry(0.2, 0.1, 0.09).translate(x, -1.16, 0.03))),
    new MeshBasicMaterial({ color: colors.hazard }),
  );
  const onMaterial = new MeshBasicMaterial({ color: colors.tileOn });
  const tilesOn = new Mesh(merged(on), onMaterial);
  group.add(plate, frame, hazard, tilesOn);
  if (off.length > 0) group.add(new Mesh(merged(off), new MeshBasicMaterial({ color: colors.tileOff })));

  group.userData.isLetter = true;
  group.userData.tiles = onMaterial;
  group.userData.frame = frameMaterial;
  group.userData.tilesMesh = tilesOn;
  group.userData.radius = 1.5;
  return group;
}
