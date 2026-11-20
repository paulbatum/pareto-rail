import { BoxGeometry, BufferGeometry, CylinderGeometry, Euler, ExtrudeGeometry, Group, Matrix4, Mesh, Quaternion, Shape, Vector3, type Material } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { glyphOnCells } from '../../../engine/glyphs';

type Point = readonly [number, number, number];

export function hardwareBatch() {
  const bins = new Map<Material, BufferGeometry[]>();
  const matrix = new Matrix4();
  const position = new Vector3();
  const scale = new Vector3();
  const orient = new Quaternion();

  function put(material: Material, geometry: BufferGeometry, xyz: Point, angles: Point) {
    matrix.compose(position.fromArray(xyz), orient.setFromEuler(new Euler(...angles)), scale.setScalar(1));
    geometry.applyMatrix4(matrix);
    const flat = geometry.index ? geometry.toNonIndexed() : geometry;
    if (flat !== geometry) geometry.dispose();
    const bin = bins.get(material) ?? [];
    bin.push(flat);
    bins.set(material, bin);
  }

  return {
    box(material: Material, dimensions: Point, xyz: Point = [0, 0, 0], angles: Point = [0, 0, 0]) {
      put(material, new BoxGeometry(...dimensions), xyz, angles);
    },
    round(material: Material, radius: number, depth: number, xyz: Point, angles: Point = [Math.PI / 2, 0, 0], sides = 10, rearRadius = radius) {
      put(material, new CylinderGeometry(radius, rearRadius, depth, sides), xyz, angles);
    },
    plate(material: Material, outline: ReadonlyArray<readonly [number, number]>, depth: number, xyz: Point = [0, 0, 0], angles: Point = [0, 0, 0]) {
      const shape = new Shape();
      outline.forEach(([x, y], i) => i === 0 ? shape.moveTo(x, y) : shape.lineTo(x, y));
      shape.closePath();
      const geometry = new ExtrudeGeometry(shape, { depth, bevelEnabled: false });
      geometry.translate(0, 0, -depth / 2);
      put(material, geometry, xyz, angles);
    },
    label(material: Material, text: string, pixel: number, xyz: Point) {
      [...text].forEach((letter, index) => {
        for (const { x, y } of glyphOnCells(letter)) {
          put(material, new BoxGeometry(pixel * .91, pixel * .91, .014),
            [xyz[0] + (x - 2 + (index - (text.length - 1) / 2) * 6) * pixel, xyz[1] + (3 - y) * pixel, xyz[2]], [0, 0, 0]);
        }
      });
    },
    finish(name: string) {
      const group = new Group();
      group.name = name;
      for (const [material, geometries] of bins) {
        const geometry = mergeGeometries(geometries);
        group.add(new Mesh(geometry, material));
        for (const part of geometries) part.dispose();
      }
      return group;
    },
  };
}
