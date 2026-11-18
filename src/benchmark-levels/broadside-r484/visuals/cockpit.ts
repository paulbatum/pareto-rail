import { BoxGeometry, BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial } from 'three';
import { additiveMaterialParameters } from '../../../engine/visual-kit';

// The player's own fighter, as much of it as the canopy shows: two wing
// cannons low in the corners of the frame. They ride the camera, so every
// bank and corkscrew has something fixed to be measured against.

export type CockpitColors = { hull: Color; shade: Color; lamp: Color; muzzle: Color };

export type Cockpit = {
  group: Group;
  /** Camera-space muzzle position for the given side (−1 left, +1 right). */
  muzzle(side: number): [number, number, number];
  /** Kick one cannon: recoil and a muzzle flare that decay over a few frames. */
  fire(side: number): void;
  update(dt: number): void;
};

const X = 3.3;
const Y = -1.92;
const Z_BACK = -1.4;
const Z_MUZZLE = -4.15;

function softDisc() {
  const positions: number[] = [];
  const colors: number[] = [];
  const segments = 12;
  for (let i = 0; i < segments; i += 1) {
    const a0 = (i / segments) * Math.PI * 2;
    const a1 = ((i + 1) / segments) * Math.PI * 2;
    positions.push(0, 0, 0, Math.cos(a0), Math.sin(a0), 0, Math.cos(a1), Math.sin(a1), 0);
    colors.push(1, 1, 1, 0, 0, 0, 0, 0, 0);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  return geometry;
}

export function createCockpit(colors: CockpitColors): Cockpit {
  const group = new Group();
  group.userData.raildIgnoreOcclusion = true;
  const hull = new MeshBasicMaterial({ color: colors.hull.clone() });
  const shade = new MeshBasicMaterial({ color: colors.shade.clone() });
  const lamp = new MeshBasicMaterial({ color: colors.lamp.clone() });
  const disc = softDisc();
  const length = Z_BACK - Z_MUZZLE;

  const cannons = [-1, 1].map((side) => {
    const cannon = new Group();
    cannon.position.set(side * X, Y, 0);
    const barrel = new Mesh(new BoxGeometry(0.34, 0.24, length), hull);
    barrel.position.z = (Z_BACK + Z_MUZZLE) / 2;
    const jacket = new Mesh(new BoxGeometry(0.5, 0.34, length * 0.5), shade);
    jacket.position.z = Z_BACK - length * 0.3;
    const collar = new Mesh(new BoxGeometry(0.44, 0.32, 0.18), shade);
    collar.position.z = Z_MUZZLE + 0.12;
    const strip = new Mesh(new BoxGeometry(0.035, 0.03, length * 0.62), lamp);
    strip.position.set(-side * 0.1, 0.135, Z_BACK - length * 0.56);
    // The wing the cannon hangs from, running out of frame.
    const wing = new Mesh(new BoxGeometry(2.6, 0.08, 1.7), shade);
    wing.position.set(side * 1.3, -0.2, Z_BACK - 0.7);
    wing.rotation.z = side * -0.16;
    const flare = new Mesh(disc, new MeshBasicMaterial(additiveMaterialParameters({ color: 0x000000, vertexColors: true, side: DoubleSide })));
    flare.position.z = Z_MUZZLE - 0.05;
    cannon.add(barrel, jacket, collar, strip, wing, flare);
    for (const child of cannon.children) (child as Mesh).raycast = () => {};
    group.add(cannon);
    return { cannon, flare, kick: 0 };
  });

  return {
    group,
    muzzle: (side) => [Math.sign(side || 1) * X, Y, Z_MUZZLE],
    fire(side) {
      cannons[side < 0 ? 0 : 1].kick = 1;
    },
    update(dt) {
      for (const entry of cannons) {
        entry.kick = Math.max(0, entry.kick - dt * 9);
        entry.cannon.position.z = entry.kick * 0.22;
        (entry.flare.material as MeshBasicMaterial).color.copy(colors.muzzle).multiplyScalar(entry.kick * 2.4);
        entry.flare.scale.setScalar(0.3 + entry.kick * 0.75);
      }
    },
  };
}
