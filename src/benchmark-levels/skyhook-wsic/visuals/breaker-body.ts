import {
  BoxGeometry,
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Leaf: the Breaker's body — hull, jaw, and four articulated legs. It is
// scenery posed every frame from the fight state; the lockable clamps and core
// are separate target meshes that sit on its knuckles and in its jaw.
// Axes: x right, +y toward the camera side, +z down the tether toward the car.

export type BreakerBodyColors = {
  red: Color;
  rust: Color;
  dark: Color;
  bone: Color;
  eye: Color;
  torch: Color;
};

export type BreakerPose = {
  yaw: number;
  /** 0..1 within the current step; legs reach on alternate steps. */
  stepPhase: number;
  stepIndex: number;
  clampAlive: readonly boolean[];
  clampRadius: number;
  clampDrop: number;
  /** 0..1 jaw spread. */
  jaw: number;
  /** 0..1 cutter heat. */
  heat: number;
  time: number;
};

function merged(parts: BufferGeometry[]) {
  const geometry = mergeGeometries(parts.map((part) => (part.index ? part.toNonIndexed() : part)), false);
  for (const part of parts) part.dispose();
  return geometry;
}

const zCylinder = (top: number, bottom: number, height: number, sides: number, z: number) =>
  new CylinderGeometry(top, bottom, height, sides).rotateX(Math.PI / 2).translate(0, 0, z);

const BODY_SCALE = 1.75;

export function createBreakerBody(colors: BreakerBodyColors) {
  const group = new Group();
  group.name = 'breaker-body';
  group.userData.raildIgnoreOcclusion = true;

  const lit = (color: Color, floor: number) =>
    new MeshLambertMaterial({ color, emissive: color.clone().multiplyScalar(floor), flatShading: true });
  // It is fought against black sky, lit mostly from behind: the emissive floor is what draws it.
  const red = lit(colors.red, 0.62);
  const rust = lit(colors.rust, 0.75);
  const dark = lit(colors.dark, 0.9);
  const bone = lit(colors.bone, 0.6);
  const eye = new MeshBasicMaterial({ color: colors.eye });
  const torch = new MeshBasicMaterial({ color: colors.torch });

  // Chunks: three pieces so the kill can tear it apart.
  const hull = new Group();
  // CylinderGeometry's "top" is +Y → after rotateX it faces +Z (down toward the car).
  hull.add(new Mesh(zCylinder(7.4, 6.2, 7, 6, -1), red));
  const plating: BufferGeometry[] = [];
  for (let i = 0; i < 6; i += 1) {
    const angle = (i / 6) * Math.PI * 2 + Math.PI / 6;
    plating.push(new BoxGeometry(5.2, 0.5, 4.6).rotateZ(angle + Math.PI / 2).translate(Math.cos(angle) * 6.1, Math.sin(angle) * 6.1, -1.2));
  }
  hull.add(new Mesh(merged(plating), rust));
  const chevrons: BufferGeometry[] = [];
  for (let i = 0; i < 6; i += 1) {
    const angle = (i / 6) * Math.PI * 2 + Math.PI / 6;
    chevrons.push(new BoxGeometry(4.6, 0.3, 0.5).rotateZ(angle + Math.PI / 2).translate(Math.cos(angle) * 6.42, Math.sin(angle) * 6.42, 0.6));
  }
  hull.add(new Mesh(merged(chevrons), bone));
  const lamps: BufferGeometry[] = [];
  for (let i = 0; i < 6; i += 1) {
    const angle = (i / 6) * Math.PI * 2;
    lamps.push(new SphereGeometry(0.42, 8, 6).translate(Math.cos(angle) * 7.1, Math.sin(angle) * 7.1, 2.3));
  }
  hull.add(new Mesh(merged(lamps), eye));

  const crown = new Group();
  crown.add(new Mesh(merged([zCylinder(5.6, 4.2, 3.4, 6, -6.2), zCylinder(2.6, 2.0, 5, 8, -10)]), rust));
  crown.add(new Mesh(merged([new BoxGeometry(14, 0.5, 0.5).translate(0, 0, -8.5), new BoxGeometry(0.5, 14, 0.5).translate(0, 0, -8.5)]), dark));

  const jaw = new Group();
  jaw.add(new Mesh(zCylinder(6.9, 6.9, 0.7, 12, 2.7), dark));
  const teeth: Mesh[] = [];
  const toothGeometry = new ConeGeometry(0.62, 2.6, 5).rotateX(Math.PI / 2).translate(0, 0, 1.3);
  for (let i = 0; i < 10; i += 1) {
    const tooth = new Mesh(toothGeometry, bone);
    tooth.userData.angle = (i / 10) * Math.PI * 2;
    jaw.add(tooth);
    teeth.push(tooth);
  }
  // The cutting ring that is chewing the tether.
  const cutter = new Mesh(new TorusGeometry(3.5, 0.13, 6, 40).translate(0, 0, 3.15), torch);
  jaw.add(cutter);

  // The authored chunk sizes are a 1:1.75 maquette of the thing itself.
  for (const chunk of [hull, crown, jaw]) chunk.scale.setScalar(BODY_SCALE);
  group.add(hull, crown, jaw);

  // Legs: unit boxes stretched between joints every frame.
  const unit = new BoxGeometry(1, 1, 1);
  const claw = merged([new BoxGeometry(2.2, 0.8, 2.0), new BoxGeometry(0.6, 2.4, 1.2).translate(-1.1, -0.8, 0), new BoxGeometry(0.6, 2.4, 1.2).translate(1.1, -0.8, 0)]);
  const legs = [0, 1, 2, 3].map(() => {
    const upper = new Mesh(unit, rust);
    const fore = new Mesh(unit, dark);
    const grip = new Mesh(claw, rust);
    group.add(upper, fore, grip);
    return { upper, fore, grip };
  });

  const hip = new Vector3();
  const knuckle = new Vector3();
  const hold = new Vector3();
  const aim = new Vector3();

  function stretch(mesh: Mesh, from: Vector3, to: Vector3, thickness: number) {
    mesh.position.copy(from).add(to).multiplyScalar(0.5);
    mesh.lookAt(group.localToWorld(aim.copy(to)));
    mesh.scale.set(thickness, thickness, from.distanceTo(to));
  }

  function pose(state: BreakerPose) {
    group.updateMatrixWorld();
    for (let i = 0; i < 4; i += 1) {
      const leg = legs[i];
      const angle = Math.PI / 4 + i * (Math.PI / 2) + state.yaw;
      const cos = Math.cos(angle);
      const sin = -Math.sin(angle);
      hip.set(cos * 11.4, sin * 11.4, -1);
      const alive = state.clampAlive[i];
      if (alive) {
        // Alternate pairs reach down the tether on alternate steps.
        const reaching = (state.stepIndex + i) % 2 === 0;
        const swing = reaching ? Math.sin(Math.min(1, state.stepPhase / 0.45) * Math.PI) : 0;
        knuckle.set(cos * state.clampRadius, sin * state.clampRadius, state.clampDrop - 1.8 - swing * 2);
        hold.set(cos * (1.6 + swing * 4), sin * (1.6 + swing * 4), 21 + (reaching ? 4 : 0) + swing * 2.5);
        leg.fore.visible = true;
        leg.grip.visible = true;
        stretch(leg.fore, knuckle, hold, 1.5);
        leg.grip.position.copy(hold);
        leg.grip.rotation.set(0, 0, angle);
      } else {
        // A shot-off leg flails from the hip.
        const flail = Math.sin(state.time * 5.3 + i * 2.1);
        knuckle.set(cos * (state.clampRadius + 2.5), sin * (state.clampRadius + 2.5), -3 + flail * 3.6);
        leg.fore.visible = false;
        leg.grip.visible = false;
      }
      stretch(leg.upper, hip, knuckle, 2.4);
    }
    for (const tooth of teeth) {
      const angle = tooth.userData.angle as number;
      const radius = 4.6 + state.jaw * 1.7;
      tooth.position.set(Math.cos(angle) * radius, Math.sin(angle) * radius, 2.6);
      tooth.rotation.set(Math.sin(angle) * state.jaw * 0.5, -Math.cos(angle) * state.jaw * 0.5, 0);
    }
    torch.color.copy(colors.torch).multiplyScalar(0.5 + state.heat * 1.6);
    const blink = Math.sin(state.time * 6) > 0 ? 1 : 0.35;
    eye.color.copy(colors.eye).multiplyScalar(blink);
  }

  return { group, hull, crown, jaw, legs, pose };
}

export type BreakerBody = ReturnType<typeof createBreakerBody>;
