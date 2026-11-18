import {
  BufferGeometry, CatmullRomCurve3, Float32BufferAttribute, Mesh, TubeGeometry, type Material, type Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { disposeObject3D } from '../../../engine/visual-kit';

export function surface(
  columns: number, rows: number,
  point: (u: number, v: number) => readonly [number, number, number],
  tint: (u: number, v: number) => readonly [number, number, number, number],
) {
  const vertices: number[] = [];
  const colors: number[] = [];
  const faces: number[] = [];
  for (let i = 0; i <= rows; i++) {
    for (let j = 0; j <= columns; j++) {
      vertices.push(...point(j / columns, i / rows));
      colors.push(...tint(j / columns, i / rows));
      if (i === rows || j === columns) continue;
      const a = i * (columns + 1) + j;
      const b = a + columns + 1;
      faces.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  const mesh = new BufferGeometry();
  mesh.setAttribute('position', new Float32BufferAttribute(vertices, 3));
  mesh.setAttribute('color', new Float32BufferAttribute(colors, 4));
  mesh.setIndex(faces);
  return mesh;
}

export function filament(points: Vector3[], radius: number, material: Material, segments = 24, closed = false) {
  const path = new CatmullRomCurve3(points, closed);
  return new Mesh(new TubeGeometry(path, segments, radius, 5, closed), material);
}

export { disposeObject3D };

/** Batch meshes that share a material, keeping the same coordinate system as their parent. */
export function batchMeshes(meshes: Mesh[], disposeSources = true) {
  const batches = new Map<Material, BufferGeometry[]>();
  for (const mesh of meshes) {
    const material = mesh.material as Material;
    mesh.updateMatrix();
    const geometry = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    geometry.applyMatrix4(mesh.matrix);
    geometry.deleteAttribute('normal');
    geometry.deleteAttribute('uv');
    const existing = batches.get(material);
    if (existing) existing.push(geometry);
    else batches.set(material, [geometry]);
    if (disposeSources) mesh.geometry.dispose();
    mesh.removeFromParent();
  }
  return Array.from(batches, ([material, geometries]) => {
    const merged = mergeGeometries(geometries);
    geometries.forEach(geometry => geometry.dispose());
    return new Mesh(merged, material);
  });
}
