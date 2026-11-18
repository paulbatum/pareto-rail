import { Color, DataTexture, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace } from 'three';
import { randomStream } from './yard';

// A radial slice through a turbulent exhaust plume. The outer folds carry soot,
// with narrow hot seams between them and a short white-hot jet at the throat.
export function flameMap() {
  const n = 160,
    bytes = new Uint8Array(n * n * 4),
    rand = randomStream(5018);
  const noise = Float32Array.from({ length: 4096 }, rand);
  function field(x: number, y: number) {
    const i = Math.floor(x),
      j = Math.floor(y);
    let a = x - i,
      b = y - j;
    a = a * a * (3 - 2 * a);
    b = b * b * (3 - 2 * b);
    const get = (dx: number, dy: number) => noise[((i + dx) & 63) + 64 * ((j + dy) & 63)];
    return (get(0, 0) * (1 - a) + get(1, 0) * a) * (1 - b) + (get(0, 1) * (1 - a) + get(1, 1) * a) * b;
  }
  function turbulence(x: number, y: number) {
    let sum = 0,
      amp = 0.55;
    for (let k = 0; k < 5; k++) {
      sum += amp * field(x, y);
      const nx = 1.66 * x - 1.17 * y + 11;
      y = 1.17 * x + 1.66 * y + 21;
      x = nx;
      amp *= 0.49;
    }
    return sum;
  }
  const stops = [0x211e31, 0x423040, 0x793b3d, 0xd75b2f, 0xffa348, 0xffdd88, 0xfff4d0].map(
    (c) => new Color(c),
  );
  const color = new Color();
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const u = ((x + 0.5) / n - 0.5) * 2,
        v = ((y + 0.5) / n - 0.5) * 2;
      const warp = turbulence(u * 3 + 8, v * 2.5 + 4);
      const f = turbulence(u * 5 + 3 * warp, v * 4.2 - warp * 3.1);
      const radius = Math.hypot(u * (1.16 + 0.16 * v), v * 1.07);
      const outer = 0.8 + (warp - 0.5) * 0.53 + (f - 0.48) * 0.28 - radius;
      const heat = Math.max(0, Math.min(1, outer * 1.1 + (f - 0.52) * 1.31 + 0.2 - Math.max(0, v) * 0.8));
      const t = heat * (stops.length - 1),
        idx = Math.floor(t);
      color
        .copy(stops[idx])
        .lerp(stops[Math.min(stops.length - 1, idx + 1)], t - idx)
        .convertLinearToSRGB();
      const i = (x + y * n) * 4;
      bytes[i] = Math.round(color.r * 255);
      bytes[i + 1] = Math.round(color.g * 255);
      bytes[i + 2] = Math.round(color.b * 255);
      bytes[i + 3] = Math.round(255 * Math.max(0, Math.min(1, outer * 5.8)) ** 0.84);
    }
  const map = new DataTexture(bytes, n, n);
  map.colorSpace = SRGBColorSpace;
  map.generateMipmaps = true;
  map.magFilter = LinearFilter;
  map.minFilter = LinearMipmapLinearFilter;
  map.needsUpdate = true;
  return map;
}
