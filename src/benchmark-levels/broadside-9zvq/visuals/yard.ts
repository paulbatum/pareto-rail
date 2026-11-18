import {
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Mesh,
  MeshBasicMaterial,
  Vector3,
} from 'three';

type Point = [number, number, number];
export type Station = [z: number, halfWidth: number, halfHeight: number, rise?: number];

// Weld the plates, lights and painted markings into a single draw per hull.
export class Shipyard {
  private points: number[] = [];
  private colors: number[] = [];
  private tint = new Color();
  private ab = new Vector3();
  private ac = new Vector3();
  tri(a: Point, b: Point, c: Point, color: number, gain = 1, shaded = true) {
    this.tint.setHex(color);
    if (shaded) {
      this.ab.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      this.ac.set(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
      const n = this.ab.cross(this.ac).normalize();
      const sun = Math.max(0, n.x * 0.5 + n.y * 0.64 - n.z * 0.58);
      const sky = Math.max(0, n.y);
      this.tint.r *= 0.31 + 0.83 * sun + 0.22 * sky;
      this.tint.g *= 0.32 + 0.64 * sun + 0.34 * sky;
      this.tint.b *= 0.53 + 0.54 * sun + 0.32 * sky;
    }
    this.tint.multiplyScalar(gain);
    this.points.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) this.colors.push(this.tint.r, this.tint.g, this.tint.b);
  }
  quad(a: Point, b: Point, c: Point, d: Point, color: number, gain = 1, shaded = true) {
    this.tri(a, b, c, color, gain, shaded);
    this.tri(a, c, d, color, gain, shaded);
  }
  loft(x: number, y: number, z: number, stations: Station[], colors: number[], gain = 1, shaded = true) {
    const rings = stations.map(([depth, w, h, rise = 0]) => {
      const cy = y + rise,
        cz = z + depth;
      return [
        [x - w * 0.76, cy + h, cz],
        [x + w * 0.76, cy + h, cz],
        [x + w, cy + h * 0.27, cz],
        [x + w, cy - h * 0.46, cz],
        [x + w * 0.63, cy - h, cz],
        [x - w * 0.63, cy - h, cz],
        [x - w, cy - h * 0.46, cz],
        [x - w, cy + h * 0.27, cz],
      ] as Point[];
    });
    for (let j = 0; j < rings.length - 1; j++)
      for (let i = 0; i < 8; i++) {
        const k = (i + 1) % 8;
        this.quad(
          rings[j][i],
          rings[j + 1][i],
          rings[j + 1][k],
          rings[j][k],
          colors[i % colors.length],
          gain,
          shaded,
        );
      }
    for (let i = 1; i < 7; i++) {
      this.tri(rings[0][0], rings[0][i], rings[0][i + 1], colors[0], gain, shaded);
      const r = rings[rings.length - 1];
      this.tri(r[0], r[i + 1], r[i], colors[0], gain, shaded);
    }
  }
  box(x: number, y: number, z: number, w: number, h: number, l: number, c: number, gain = 1, shaded = true) {
    const a = x - w / 2,
      b = x + w / 2,
      d = y - h / 2,
      e = y + h / 2,
      f = z - l / 2,
      g = z + l / 2;
    this.quad([a, e, f], [a, e, g], [b, e, g], [b, e, f], c, gain, shaded);
    this.quad([a, d, g], [a, d, f], [b, d, f], [b, d, g], c, gain, shaded);
    this.quad([a, d, f], [a, d, g], [a, e, g], [a, e, f], c, gain, shaded);
    this.quad([b, d, g], [b, d, f], [b, e, f], [b, e, g], c, gain, shaded);
    this.quad([b, d, f], [a, d, f], [a, e, f], [b, e, f], c, gain, shaded);
    this.quad([a, d, g], [b, d, g], [b, e, g], [a, e, g], c, gain, shaded);
  }
  geometry() {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.points, 3));
    g.setAttribute('color', new Float32BufferAttribute(this.colors, 3));
    g.computeBoundingSphere();
    return g;
  }
}
export const metal = new MeshBasicMaterial({ vertexColors: true, side: DoubleSide });
export function shipMesh(yard: Shipyard) {
  return new Mesh(yard.geometry(), metal);
}

export function randomStream(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
