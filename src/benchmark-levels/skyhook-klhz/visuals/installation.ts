import { Group, MathUtils, Mesh, MeshBasicMaterial, BoxGeometry } from 'three';
import { Assembly } from './fabrication';
import type { Point } from './fabrication';
import type { Livery } from './models';
import { CABLE, RAIL_LENGTH } from '../gameplay';

export function buildTether(p: Livery) {
  const a = new Assembly();
  // Parallel laminated traction ribbons and a constantly spaced chain of
  // splice plates. They converge on the same throat that receives the car.
  const cx = CABLE.x,
    cy = CABLE.y,
    extent = RAIL_LENGTH + 65;
  for (const side of [-1, 1]) {
    a.box([cx + side * 0.78, cy, -extent / 2 + 16], [0.37, 0.77, extent], p.grey);
    a.box([cx + side * 0.82, cy + 0.42, -extent / 2 + 16], [0.23, 0.08, extent], p.white);
  }
  a.box([cx, cy - 0.2, -extent / 2 + 16], [1.42, 0.33, extent], p.dark);
  for (let i = -2; i < extent / 4; i++) {
    const z = -i * 4;
    a.box([cx, cy + 0.11, z], [1.27, 0.21, 0.58], p.joint);
    a.box([cx, cy + 0.23, z], [0.58, 0.05, 0.31], i % 4 === 0 ? p.orange : p.grey);
    a.rod([cx - 0.6, cy + 0.04, z], [cx + 0.6, cy + 0.04, z - 3.5], 0.09, p.grey);
    if (i % 6 === 0) {
      a.box([cx, cy, z], [2.12, 1.07, 0.66], p.white);
      a.box([cx, cy + 0.55, z], [1.85, 0.08, 0.36], p.orange);
    }
  }
  const mesh = a.mesh();
  mesh.name = 'Traction ribbons';
  return mesh;
}

export function buildCar(p: Livery) {
  const group = new Group(),
    a = new Assembly();
  // Nose of the observation car, viewed from the open defensive blister.
  a.box([0, -6.83, -4.2], [15.4, 1.54, 6.9], p.joint);
  for (let i = 0; i < 7; i++) {
    a.box([-6.63 + i * 2.18, -5.98, -4.12], [2.13, 0.34, 6.55], i % 3 === 0 ? p.grey : p.white);
    a.box([-6.63 + i * 2.18, -5.79, -6.71], [2.09, 0.051, 0.1], p.joint);
  }
  for (const s of [-1, 1]) {
    a.box([s * 6.81, -5.57, -6.68], [1.65, 1.24, 4.06], p.dark);
    a.box([s * 6.81, -4.96, -6.96], [1.5, 0.24, 3.18], p.white);
    a.box([s * 6.81, -4.79, -7.86], [1.51, 0.17, 0.72], p.orange);
    for (let i = 0; i < 6; i++) a.box([s * 6.81, -4.78, -6.95 + i * 0.25], [1, 0.08, 0.12], p.joint);
    a.box([s * 6.81, -4.781, -7.62], [1.08, 0.04, 0.14], p.joint);
    for (let j = 0; j < 5; j++)
      a.box([s * 6.81 + (j - 2) * 0.19, -4.74, -7.62], [0.09, 0.05, 0.14], p.white, 0, 0.39);
    for (const x of [-0.59, 0.59])
      for (const z of [-8.32, -5.49]) a.drum([s * 6.81 + x, -4.79, z], 0.078, 0.07, p.joint, 0);
    // Handholds and braced terminals give the forward deck a human scale.
    for (const z of [-5.85, -8.25]) a.rod([s * 7.1, -5, z], [s * 7.1, -4.35, z], 0.12, p.dark);
    a.rod([s * 7.1, -4.35, -5.85], [s * 7.1, -4.35, -8.25], 0.15, p.orange);
  }
  // The load carriage wraps the two edges of the moving central belt.
  for (const s of [-1, 1]) {
    const x = CABLE.x + s * 1.42;
    a.box([x, -5.65, -8.9], [0.82, 1.36, 3.9], p.orange);
    for (const z of [-7.61, -10.13]) {
      a.drum([x, -5.3, z], 0.61, 0.93, p.dark, 0, Math.PI / 2);
      a.drum([x + s * 0.45, -5.3, z], 0.36, 0.15, p.grey, 0, Math.PI / 2);
      for (let b = 0; b < 6; b++) {
        const angle = (b * Math.PI) / 3;
        a.drum(
          [x + s * 0.54, -5.3 + 0.265 * Math.cos(angle), z + 0.265 * Math.sin(angle)],
          0.052,
          0.07,
          p.dark,
          0,
          Math.PI / 2,
        );
      }
      a.drum([x + s * 0.57, -5.3, z], 0.144, 0.11, p.foil, 0, Math.PI / 2);
    }
  }
  a.box([3.05, -5.69, -7.04], [2.94, 0.35, 1], p.grey);
  for (const x of [2.05, 4.05]) {
    a.rod([x, -5.71, -7.29], [x, -4.82, -7.42], 0.23, p.joint);
    a.rod([x, -5.71, -6.65], [x, -4.85, -7.4], 0.15, p.grey);
  }
  // An angled inspection panel faces the operator.
  const dash = new Assembly();
  dash.box([0, 0, 0], [3.25, 0.99, 0.35], p.joint);
  dash.box([-0.91, 0.04, 0.19], [1.2, 0.77, 0.07], p.orange);
  dash.stencil('07', [-0.91, 0.04, 0.24], 0.075, p.dark);
  dash.stencil('SHOES', [0.67, 0.2, 0.25], 0.04, p.white);
  const console = dash.mesh();
  console.position.set(3.05, -4.84, -7.36);
  console.rotation.x = -0.25;
  group.add(console);
  const shoes: Mesh<BoxGeometry, MeshBasicMaterial>[] = [];
  for (let i = 0; i < 3; i++) {
    const lamp = new Mesh(new BoxGeometry(0.31, 0.135, 0.05), new MeshBasicMaterial({ color: p.lamp }));
    lamp.position.set(3.36 + i * 0.38, -4.96, -7.11);
    group.add(lamp);
    shoes.push(lamp);
  }
  group.add(a.mesh());
  group.name = 'Car 07';
  return { group, shoes };
}

export function buildStation(p: Livery) {
  const group = new Group(),
    a = new Assembly();
  const sides = 12,
    radius = 16;
  const polar = (r: number, i: number, z: number): Point => [
    Math.cos((i * 2 * Math.PI) / sides) * r,
    Math.sin((i * 2 * Math.PI) / sides) * r,
    z,
  ];
  // Bolted pressure drum with an open bore, service galleries, and radiator
  // wings. All the inner ribs are real geometry that the camera travels past.
  for (let i = 0; i < sides; i++) {
    const angle = ((i + 0.5) * Math.PI * 2) / sides;
    const module = new Assembly();
    module.box([0, 0, -9], [8.7, 4.4, 21], p.joint);
    module.box([0, 0.5, 1.65], [8.46, 3.05, 1.8], p.white);
    module.box([0, -1.54, 0.8], [8.04, 0.55, 2.55], i % 3 === 0 ? p.orange : p.grey);
    for (let j = 0; j < 4; j++) module.box([-2.7 + j * 1.8, 0.88, 2.61], [1.4, 0.67, 0.18], p.dark);
    for (let j = 0; j < 7; j++) module.box([0, -2.27, -j * 3], [8.07, 0.25, 0.21], p.grey);
    // Deep receiving well. Alternating frame hoops, pressure-wall seams
    // and work lights continue inside the entrance down to the end hatch.
    module.box([0, -0.1, -43], [8.93, 2.2, 51], p.grey);
    for (let k = 0; k < 6; k++) {
      const z = -22 - k * 8;
      module.box([0, -1.31, z], [8.12, 0.4, 7.5], k % 2 ? p.grey : p.white);
      module.box([0, -1.68, z + 3.44], [8.32, 0.46, 0.47], p.joint);
      module.box([-2.84, -1.68, z], [0.4, 0.26, 5.3], p.orange);
      module.box([2.33, -1.7, z + 1.1], [1.62, 0.26, 0.91], p.dark);
      module.box([2.33, -1.86, z + 1.1], [1.28, 0.12, 0.57], p.lamp);
    }
    const panel = module.mesh();
    panel.position.set(Math.cos(angle) * radius, Math.sin(angle) * radius, 0);
    panel.rotation.z = angle - Math.PI / 2;
    group.add(panel);
    a.rod(polar(20.4, i, -7), polar(20.4, i + 1, -7), 0.68, p.white);
    a.rod(polar(20.4, i, -7), polar(16.6, i, 0), 0.51, p.grey);
    a.rod(polar(14, i, -18), polar(14, i + 1, -18), 0.62, p.orange);
    a.rod(polar(12, i, -26), polar(12, i + 1, -26), 1, p.grey);
    a.rod(polar(12, i, -26), polar(13, i, -55), 1.3, p.white);
  }
  for (const s of [-1, 1]) {
    a.rod([s * 16, 0, -11], [s * 52, 0, -11], 1.35, p.white);
    for (let i = 0; i < 4; i++) {
      const x = s * (24 + i * 7.65);
      a.box([x, 0, -11], [7.28, 13.2, 0.55], p.joint, 0, 0, 0);
      for (const y of [-4.7, -1.53, 1.64, 4.81]) {
        a.box([x, y, -10.65], [7.04, 2.91, 0.15], p.solar);
        for (let j = -2; j <= 2; j++) a.box([x + j * 1.25, y, -10.5], [0.065, 2.84, 0.09], p.grey);
      }
    }
  }
  // Station service modules sit behind the capture drum. The unbalanced
  // silhouette comes from its pressure vessels and an offset antenna farm.
  a.rod([0, 12, -32], [20, 24, -32], 1.9, p.grey);
  a.rod([8, 16, -29], [20, 21, -29], 0.8, p.white);
  for (const x of [16.2, 21.3]) {
    a.drum([x, 21.4, -30], 2.65, 16, p.white);
    a.drum([x, 21.4, -21.8], 2.18, 0.59, p.joint);
    a.drum([x, 21.4, -21.4], 1.43, 0.55, p.orange);
    for (const z of [-35, -29, -24]) a.drum([x, 21.4, z], 2.8, 0.62, p.grey);
    a.rod([x, 23, -29], [x + 2.3, 29.9, -30], 0.23, p.grey);
    a.box([x + 2.3, 29.9, -30], [3.1, 0.24, 0.5], p.orange);
  }
  a.rod([-13, 6, -18], [-25, 16, -18], 0.93, p.grey);
  for (let i = 0; i < 5; i++) {
    a.rod([-13 - i * 2.4, 7.8 + i * 1.9, -18], [-15.8 - i * 2.4, 7.2 + i * 1.9, -18], 0.26, p.white);
    a.rod([-15.8 - i * 2.4, 7.2 + i * 1.9, -18], [-15.4 - i * 2.4, 9.7 + i * 1.9, -18], 0.26, p.white);
  }
  a.rod([-25, 15, -18], [-29, 23, -16], 0.35, p.white);
  a.drum([-25.6, 18, -18], 2.02, 0.41, p.grey, -0.42, 0.39);
  a.rod([0, 16, -10], [0, 34, -10], 0.8, p.white);
  a.rod([-6, 24, -10], [6, 24, -10], 0.33, p.orange);
  // End bulkhead with its docking alignment target and stencilled bay number.
  a.drum([0, 0, -68], 18, 2, p.joint);
  for (let i = 0; i < 12; i++) {
    const r = (i * Math.PI) / 6;
    a.box([11.2 * Math.cos(r), 11.2 * Math.sin(r), -66.75], [4.5, 2, 0.52], p.grey, 0, 0, r);
    a.box(
      [9.5 * Math.cos(r), 9.5 * Math.sin(r), -66.4],
      [1.45, 0.78, 0.25],
      i % 3 === 0 ? p.orange : p.white,
      0,
      0,
      r,
    );
  }
  a.drum([0, 0, -66.7], 8.2, 1, p.white);
  a.box([0, 0, -65.9], [13, 4.4, 0.6], p.dark);
  a.stencil('PORT 07', [0, 0.02, -65.45], 0.32, p.white);
  group.add(a.mesh());
  const doors: Mesh[] = [];
  for (const s of [-1, 1]) {
    const slab = new Assembly();
    slab.box([s * 6.6, 0, -1.9], [13.1, 25, 1.3], p.grey);
    slab.box([s * 0.45, 0, -1.04], [0.76, 24, 0.55], p.orange);
    for (let i = 0; i < 5; i++) slab.box([s * 6.8, -9.5 + i * 4.7, -1.18], [11.23, 4.09, 0.4], p.white);
    slab.stencil(s < 0 ? 'PORT' : '07', [s * 6.3, 0.2, -0.94], s < 0 ? 0.33 : 0.52, p.joint);
    const door = slab.mesh();
    group.add(door);
    doors.push(door);
  }
  group.position.z = -RAIL_LENGTH + 27;
  group.rotation.set(0.055, -0.07, -0.17);
  return {
    group,
    open(t: number) {
      doors.forEach((door, i) => {
        door.position.x = (i * 2 - 1) * MathUtils.smoothstep(t, 0, 1) * 14.6;
      });
    },
  };
}

// Launch-side weather instruments on the unpressurized side of the loading
// gantry. The three platforms disappear at different rates on liftoff.
export function buildLaunchStructures(p: Livery) {
  const frame = new Assembly();
  for (const [x, y, z, height] of [
    [31, -2, -45, 26],
    [-34, 5, -56, 22],
    [56, 14, -72, 30],
  ]) {
    for (const dx of [-1.12, 1.12])
      for (const dy of [-1.12, 1.12]) {
        frame.rod([x + dx, y + dy, 14], [x + dx, y + dy, z], 0.26, p.grey);
      }
    for (let dz = 12; dz > z; dz -= 4.2) {
      for (const side of [-1, 1]) {
        frame.rod([x - 1.12, y + side * 1.12, dz], [x + 1.12, y + side * 1.12, dz - 4.2], 0.14, p.grey);
        frame.rod([x + side * 1.12, y - 1.12, dz], [x + side * 1.12, y + 1.12, dz - 4.2], 0.14, p.grey);
      }
    }
    frame.box([x, y, z], [6.3, 4.5, 1.2], p.joint);
    frame.box([x, y, z - 0.72], [5.9, 4.16, 0.5], p.white);
    frame.box([x, y, z - 1.1], [2.85, 2.7, 0.88], p.orange);
    frame.rod([x, y, z], [x, y, z - height], 0.25, p.grey);
    for (let k = 1; k <= 5; k++) {
      frame.rod([x, y, z - (height * k) / 6], [x, y, z - (height * k) / 6 - 1.33], 0.31, p.orange);
    }
    frame.rod([x - 3, y, z - height * 0.73], [x + 3, y, z - height * 0.73], 0.21, p.white);
  }
  return frame.mesh();
}
