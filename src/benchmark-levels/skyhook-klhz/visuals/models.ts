import { Group, Mesh, MeshBasicMaterial, RingGeometry } from 'three';
import { Assembly } from './fabrication';
export type Livery = {
  white: number;
  grey: number;
  dark: number;
  joint: number;
  orange: number;
  foil: number;
  lamp: number;
  solar: number;
};

export function targetModel(kind: string, p: Livery, letter?: string) {
  const root = new Group(),
    body = new Assembly();
  if (kind === 'letter') {
    body.box([0, 0, -0.16], [1.86, 2.36, 0.32], p.joint);
    body.box([0, 0, 0.015], [1.69, 2.16, 0.08], p.dark);
    body.box([-0.82, 0, 0.09], [0.075, 2.12, 0.05], p.orange);
    body.stencil(letter ?? 'S', [0, 0.04, 0.09], 0.235, p.white);
    for (const x of [-0.65, 0.65]) body.drum([x, -0.94, 0.1], 0.05, 0.04, p.grey);
  } else if (kind === 'petrel') {
    for (const s of [-1, 1]) {
      const wing = new Assembly();
      // Two creased sailcloth panels separated by an exposed spar.
      const patch = (points: number[][], ridge: [number, number, number], color: number) => {
        const mirrored = points.map(([x, y, z]) => [s * x, y, z]);
        wing.panel(s < 0 ? mirrored.reverse() : mirrored, [ridge[0] * s, ridge[1], ridge[2]], 0.07, color);
      };
      patch(
        [
          [0.16, -0.19, 0],
          [1.32, -0.3, -0.26],
          [1.8, 0.63, -0.35],
          [0.34, 0.08, 0.19],
        ],
        [0.94, 0.16, 0.14],
        p.white,
      );
      patch(
        [
          [1.34, -0.32, -0.26],
          [2.92, 0.12, -1],
          [3.16, 0.91, -0.85],
          [1.84, 0.64, -0.35],
        ],
        [2.24, 0.43, -0.38],
        p.orange,
      );
      wing.rod([s * 0.23, 0.09, 0.17], [s * 3.18, 0.91, -0.86], 0.093, p.dark);
      wing.rod([s * 0.64, -0.42, -0.3], [s * 2.28, 0.51, -0.4], 0.032, p.joint);
      const part = wing.mesh();
      part.name = 'sail' + s;
      root.add(part);
    }
    body.drum([0, 0, 0.18], 0.34, 1.7, p.joint);
    body.drum([0, 0, 1.01], 0.25, 0.18, p.orange);
    body.drum([0, 0, 1.12], 0.12, 0.06, p.lamp);
    body.rod([0, 0, -0.68], [0, -0.65, -1.3], 0.14, p.grey);
  } else if (kind === 'needle') {
    body.drum([0, 0, 0], 0.44, 1.9, p.joint);
    body.drum([0, 0, 0.72], 0.49, 0.56, p.orange);
    body.drum([0, 0, 1.08], 0.26, 0.3, p.white);
    for (let i = 0; i < 3; i++) {
      const fin = new Assembly();
      fin.panel(
        [
          [0.2, -0.18, 0.72],
          [1.68, -0.42, -0.9],
          [1.4, 0.02, -1.4],
          [0.24, 0.28, -0.55],
        ],
        [0.87, 0.03, -0.33],
        0.12,
        i === 1 ? p.orange : p.white,
      );
      fin.rod([0.3, -0.2, 0.4], [1.62, -0.38, -0.91], 0.1, p.grey);
      const part = fin.mesh();
      part.rotation.z = (i * Math.PI * 2) / 3;
      root.add(part);
    }
  } else if (kind === 'borer' || kind === 'limpet') {
    const borer = kind === 'borer';
    body.drum([0, 0, 0], borer ? 0.65 : 0.95, 0.86, p.dark);
    body.drum([0, 0, 0.48], borer ? 0.56 : 0.78, 0.2, p.orange);
    body.drum([0, 0, 0.61], 0.36, 0.11, p.joint);
    body.drum([0, 0, 0.72], 0.18, 0.16, p.lamp);
    for (let i = 0; i < (borer ? 2 : 4); i++) {
      const fork = new Assembly();
      fork.rod([0.48, 0.08, 0], [1.16, 0.72, -0.14], 0.23, p.grey);
      if (borer) {
        fork.box([1.46, 0.66, 0], [0.73, 1.42, 1.1], p.white);
        fork.drum([1.46, 0.66, 0.6], 0.34, 0.19, p.dark);
        fork.drum([1.46, 0.66, 0.74], 0.14, 0.16, p.orange);
        fork.rod([1.6, 0.03, 0], [1.22, -0.95, 0.78], 0.15, p.orange);
      } else {
        fork.box([1.4, 0.55, 0.1], [1.07, 0.44, 0.57], p.white, 0, 0, -0.35);
        fork.rod([1.85, 0.34, 0.1], [1.62, -0.2, 0.82], 0.17, p.orange);
      }
      const part = fork.mesh();
      part.rotation.z = (i * Math.PI * 2) / (borer ? 2 : 4);
      root.add(part);
    }
  } else {
    // Derrick's throat surrounds the track. Its leading pair of bogies
    // supports its weight while the trailing pair travels to the next grip.
    body.box([0, 0.2, -0.5], [6.5, 3.35, 4.4], p.joint);
    for (const s of [-1, 1]) {
      body.box([s * 2.45, 0.35, 0.9], [2.1, 3.2, 2.7], p.orange, 0, s * 0.13, 0);
      body.box([s * 2.52, 1.35, 2.33], [1.68, 0.53, 0.18], p.orange);
      for (let i = 0; i < 5; i++) body.box([s * 2.47, -0.5 + i * 0.2, 2.32], [1.34, 0.105, 0.18], p.dark);
      body.drum([s * 3.25, 0.2, -1.92], 1.15, 2.5, p.grey);
      body.rod([s * 2.8, 1.8, -0.4], [s * 3.6, 3.5, -1.5], 0.1, p.orange);
      for (let i = 0; i < 2; i++) {
        const arm = new Assembly();
        arm.rod([s * 2.6, 0.0, 0], [s * (6.2 + i), -1.4, -1], 0.88, p.grey, 1.18);
        arm.rod([s * 2.8, 0.48, 0.55], [s * (6 + i), -1, 0.1], 0.22, p.foil);
        arm.drum([s * (6.2 + i), -1.4, -0.4], 0.69, 1.65, p.orange);
        arm.rod([s * (6.2 + i), -1.5, -0.7], [s * (3.4 + i), -4.2, 1.4], 0.73, p.white);
        arm.rod([s * (3.4 + i), -4.2, 1.4], [s * 0.8 - 1.05, -3.6, 2.0], 0.48, p.dark);
        arm.box([s * 0.8 - 1.05, -3.45, 2.1], [0.5, 0.72, 1.3], p.orange);
        const leg = arm.mesh();
        leg.name = 'bogie' + s + ':' + i;
        leg.position.z = -i * 4;
        root.add(leg);
      }
    }
    // Raised walking fairleads and their telescoping pistons make the rear
    // half of this machine legible above the leading claws, even head-on.
    for (const s of [-1, 1]) {
      const boom = new Assembly();
      boom.rod([s * 2.15, 1.47, -2], [s * 4.46, 4.25, -3.2], 0.8, p.dark, 1.1);
      boom.rod([s * 2.9, 1.64, -1.47], [s * 4.64, 3.75, -2.44], 0.28, p.foil);
      boom.drum([s * 4.64, 4.02, -2.63], 0.72, 1.41, p.orange);
      boom.rod([s * 4.6, 4.02, -2.5], [s * 7.15, 2.7, -1.4], 0.7, p.white, 1.1);
      boom.rod([s * 7.15, 2.7, -1.4], [s * 7.97, 1.13, -0.5], 0.38, p.joint);
      boom.rod([s * 7.97, 1.13, -0.5], [s * 7.36, 0.68, -0.16], 0.25, p.orange);
      const part = boom.mesh();
      part.name = 'hoist' + s;
      root.add(part);
      for (let i = 0; i < 4; i++) body.box([s * (2.04 + i * 0.31), 0.04, 2.34], [0.13, 1.5, 0.18], p.grey);
      body.box([s * 2.56, 1.38, 2.47], [1.43, 0.32, 0.12], p.dark);
      for (let i = 0; i < 4; i++)
        body.box([s * 2.55 + (i - 1.5) * 0.3, 1.38, 2.55], [0.14, 0.33, 0.08], p.orange, 0, 0, -0.38);
    }
    body.box([0, 2.0, -1.93], [2.65, 1.16, 2.18], p.orange);
    for (let i = 0; i < 6; i++) body.box([-1.06 + i * 0.42, 2.16, -0.78], [0.18, 0.54, 0.22], p.dark);
    body.drum([0, 0, 1.7], 1.62, 1.2, p.dark);
    body.drum([0, 0, 2.4], 1.32, 0.4, p.orange);
    body.drum([0, 0, 2.64], 0.94, 0.25, p.joint);
    body.drum([0, 0, 2.85], 0.71, 0.24, p.lamp);
    body.drum([0, 0, 3.01], 0.4, 0.12, p.dark);
    body.drum([0, 0, 3.11], 0.23, 0.12, p.orange);
    for (let i = 0; i < 3; i++) {
      const shutter = new Assembly();
      shutter.panel(
        [
          [-0.96, 0.64, 3.23],
          [-0.56, 0.27, 3.23],
          [0.58, 0.26, 3.23],
          [1.12, 0.87, 3.23],
          [0.77, 1.42, 3.13],
          [-0.67, 1.46, 3.13],
        ],
        [0, 0.87, 3.46],
        0.13,
        p.white,
      );
      shutter.box([0, 1.16, 3.43], [0.8, 0.16, 0.08], p.orange);
      const part = shutter.mesh();
      part.name = 'shield' + i;
      part.rotation.z = (i * Math.PI * 2) / 3;
      root.add(part);
    }
  }
  root.add(body.mesh(kind === 'letter'));
  return root;
}

export function sightModel(p: Livery) {
  const root = new Group(),
    brackets = new Assembly();
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2,
      x = Math.cos(a),
      y = Math.sin(a);
    brackets.rod([x * 0.34, y * 0.34, 0], [x * 0.65, y * 0.65, 0], 0.124, p.dark);
    brackets.rod([x * 0.36, y * 0.36, 0.04], [x * 0.59, y * 0.59, 0.04], 0.067, p.white);
  }
  brackets.drum([0, 0, 0.01], 0.06, 0.06, p.white);
  const cursor = brackets.mesh(true);
  cursor.material = new MeshBasicMaterial({ vertexColors: true, depthTest: false, depthWrite: false });
  root.add(cursor);
  for (let i = 0; i < 6; i++) {
    const pip = new Mesh(
      new RingGeometry(0.72, 0.79, 8, 1, (i * Math.PI) / 3 + 0.08, 0.85),
      new MeshBasicMaterial({ color: p.orange, depthTest: false }),
    );
    pip.name = 'pip' + i;
    root.add(pip);
  }
  root.renderOrder = 30;
  root.traverse((child) => {
    child.renderOrder = 30;
  });
  return root;
}
