import { BackSide, BufferGeometry, DoubleSide, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, SphereGeometry, Vector3 } from 'three';

function fractional(value: number) { return value - Math.floor(value); }
function hash(x: number, y: number) { return fractional(Math.sin(x * 127.1 + y * 311.7 + 4.26) * 43758.5453); }
function mix(a: number, b: number, t: number) { return a + (b - a) * t; }

function noise(x: number, y: number) {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const u = x - i;
  const v = y - j;
  const a = u * u * (3 - 2 * u);
  const b = v * v * (3 - 2 * v);
  return mix(mix(hash(i, j), hash(i + 1, j), a), mix(hash(i, j + 1), hash(i + 1, j + 1), a), b);
}

function cloud(x: number, y: number) {
  return noise(x, y) * 0.53 + noise(x * 2.1 + 4, y * 2.07) * 0.26
    + noise(x * 4.4, y * 4.13 + 6) * 0.13 + noise(x * 9, y * 8.8) * 0.08;
}

export function buildNebula() {
  const dome = new Group();
  const shell = new SphereGeometry(6400, 256, 144);
  const positions = shell.attributes.position;
  const colors: number[] = [];

  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i) / 6400;
    const y = positions.getY(i) / 6400;
    const z = positions.getZ(i) / 6400;
    const u = x * 2.8 + z * 0.85;
    const v = y * 2.55 + z * 1.6;
    const dust = cloud(u * 4.4 + 9, v * 4.4 + 9);
    const flow = cloud(u * 3.0 + 18, v * 3.1 - 4);
    const fine = cloud(u * 10.5 - 2, v * 10.8 + 8);
    const dense = Math.max(0, (cloud(u * 4 + dust * 1.7, v * 5.0 + flow * 1.25) - 0.23) * 1.38);
    const curving = y + 0.24 * Math.sin(3.3 * x + 1.2 * z) + 0.38 * x - 0.12 + (flow - 0.5) * 0.34;
    const lane = Math.exp(-((curving + 0.06) ** 2) * 5.8);
    const edge = Math.exp(-((curving - 0.13 + (fine - 0.5) * 0.09) ** 2) * 40);
    const gulf = Math.exp(-((y + 0.03 * x + (dust - 0.5) * 0.22) ** 2) * 43)
      * Math.exp(-((x - 0.02) ** 2) * 2.7);
    const rose = dense ** 1.3 * lane * (0.92 - gulf * 0.78) * (0.8 + (fine - 0.5) * 0.63);
    const amber = edge * Math.max(0, (dust - 0.40) * 1.5) * (0.54 + 0.46 * Math.sin(x * 2.25 + z + 1.45) ** 2);
    const umber = flow * 0.015 * (1 - lane * 0.62);
    colors.push(0.004 + rose * 0.39 + amber * 0.82 + umber,
      0.002 + rose * 0.020 + amber * 0.40 + umber * 0.32,
      0.011 + rose * 0.182 + amber * 0.067 + umber * 2.15);
  }

  shell.setAttribute('color', new Float32BufferAttribute(colors, 3));
  dome.add(new Mesh(shell, new MeshBasicMaterial({ vertexColors: true, side: BackSide, toneMapped: false })));

  const starPositions: number[] = [];
  const starColors: number[] = [];
  const starIndices: number[] = [];
  const direction = new Vector3();
  const right = new Vector3();
  const up = new Vector3();
  const p = new Vector3();
  const worldY = new Vector3(0, 1, 0);
  for (let i = 0; i < 1850; i++) {
    const y = hash(i, 4) * 2 - 1;
    const azimuth = hash(i, 8) * Math.PI * 2;
    const r = Math.sqrt(1 - y * y);
    direction.set(r * Math.cos(azimuth), y, r * Math.sin(azimuth));
    right.crossVectors(worldY, direction).normalize();
    up.crossVectors(direction, right);
    const bright = hash(i, 12);
    const spike = bright > 0.988;
    const size = 1.4 + bright ** 6 * (spike ? 15 : 7);
    p.copy(direction).multiplyScalar(6250);
    const shade = 0.17 + bright ** 4 * (spike ? 2.1 : 1.0);
    const warmth = hash(i, 19);
    const center = starPositions.length / 3;
    starPositions.push(p.x, p.y, p.z);
    starColors.push(shade * (0.8 + warmth * 0.25), shade * (0.85 + warmth * 0.1), shade * (1.1 - warmth * 0.42));

    for (let j = 0; j < 4; j++) {
      const angle = j * Math.PI / 2 + (spike ? 0 : Math.PI / 4);
      const stretch = spike && j % 2 === 1 ? 1.65 : 1;
      const point = p.clone().addScaledVector(right, Math.cos(angle) * size).addScaledVector(up, Math.sin(angle) * size * stretch);
      starPositions.push(point.x, point.y, point.z);
      starColors.push(shade * 0.03, shade * 0.03, shade * 0.04);
      starIndices.push(center, center + 1 + j, center + 1 + (j + 1) % 4);
    }
  }
  const stars = new BufferGeometry();
  stars.setAttribute('position', new Float32BufferAttribute(starPositions, 3));
  stars.setAttribute('color', new Float32BufferAttribute(starColors, 3));
  stars.setIndex(starIndices);
  dome.add(new Mesh(stars, new MeshBasicMaterial({ vertexColors: true, side: DoubleSide, toneMapped: false })));
  dome.userData.raildIgnoreOcclusion = true;
  return dome;
}
