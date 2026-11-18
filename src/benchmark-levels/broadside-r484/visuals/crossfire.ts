import { BufferGeometry, Color, Float32BufferAttribute, Group, LineSegments, Mesh, Vector3 } from 'three';
import { LineBasicNodeMaterial, MeshBasicNodeMaterial } from 'three/webgpu';
import { attribute, cameraPosition, float, mix, positionLocal, smoothstep, time, uniform, vec3 } from 'three/tsl';
import { additiveMaterialParameters } from '../../../engine/visual-kit';
import type { Rng } from '../../../engine/rng';

// The crossfire: hundreds of capital-ship tracers animated entirely in the
// vertex shader (one draw call), and the dust the canopy tears through.
// Which ships are shooting at which is decided by the spine and passed in.

export type TracerLane = {
  from: Vector3;
  to: Vector3;
  team: 'home' | 'enemy';
  /** Shots per second down this lane. */
  rate: number;
  length: number;
  width: number;
  intensity: number;
};

export type Crossfire = {
  mesh: Mesh;
  /** Per-side brightness; the enemy's guns fall silent when the flagship dies. */
  homeFire: ReturnType<typeof makeUniform>;
  enemyFire: ReturnType<typeof makeUniform>;
};

const makeUniform = (value: number) => uniform(value);

export function createCrossfire(lanes: readonly TracerLane[], homeColor: Color, enemyColor: Color, rng: Rng): Crossfire {
  const origins: number[] = [];
  const travels: number[] = [];
  const params: number[] = [];
  const corners: number[] = [];
  const teams: number[] = [];
  const positions: number[] = [];
  const indices: number[] = [];

  lanes.forEach((lane, index) => {
    const travel = lane.to.clone().sub(lane.from);
    const phase = rng();
    for (const [along, side] of [[0, -1], [0, 1], [1, -1], [1, 1]] as const) {
      origins.push(lane.from.x, lane.from.y, lane.from.z);
      travels.push(travel.x, travel.y, travel.z);
      params.push(phase, lane.rate, lane.length, lane.width);
      corners.push(along, side);
      teams.push(lane.team === 'enemy' ? 1 : 0, lane.intensity);
      positions.push(lane.from.x, lane.from.y, lane.from.z);
    }
    const base = index * 4;
    indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  });

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('origin', new Float32BufferAttribute(origins, 3));
  geometry.setAttribute('travel', new Float32BufferAttribute(travels, 3));
  geometry.setAttribute('params', new Float32BufferAttribute(params, 4));
  geometry.setAttribute('corner', new Float32BufferAttribute(corners, 2));
  geometry.setAttribute('team', new Float32BufferAttribute(teams, 2));
  geometry.setIndex(indices);

  const homeFire = makeUniform(1);
  const enemyFire = makeUniform(1);
  const material = new MeshBasicNodeMaterial(additiveMaterialParameters({ side: 2 as const }));
  const origin = attribute<'vec3'>('origin', 'vec3');
  const travel = attribute<'vec3'>('travel', 'vec3');
  const param = attribute<'vec4'>('params', 'vec4');
  const corner = attribute<'vec2'>('corner', 'vec2');
  const team = attribute<'vec2'>('team', 'vec2');

  // Each lane fires for 40% of its period and rests for the remainder, so
  // the sky pulses with salvos instead of streaming evenly.
  const cycle = time.mul(param.y).add(param.x).fract();
  const flight = cycle.div(0.4).clamp(0, 1);
  const axis = travel.normalize();
  const point = origin.add(travel.mul(flight)).sub(axis.mul(param.z.mul(corner.x)));
  const sideways = axis.cross(cameraPosition.sub(point)).normalize();
  // Width grows with range so far lanes stay visible and near misses stay thin.
  const range = cameraPosition.sub(point).length();
  const width = param.w.mul(range.div(150).clamp(0.22, 2.2));
  material.positionNode = point.add(sideways.mul(width.mul(corner.y)));

  const live = smoothstep(float(0), float(0.03), flight).mul(smoothstep(float(1), float(0.94), flight)).mul(float(1).sub(smoothstep(float(0.4), float(0.401), cycle)));
  const fire = mix(homeFire, enemyFire, team.x);
  const base = mix(vec3(homeColor.r, homeColor.g, homeColor.b), vec3(enemyColor.r, enemyColor.g, enemyColor.b), team.x);
  // Hot head, cooler tail.
  material.colorNode = base.mul(team.y).mul(live).mul(fire).mul(float(1.25).sub(corner.x.mul(0.85)));

  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.userData.raildIgnoreOcclusion = true;
  mesh.raycast = () => {};
  return { mesh, homeFire, enemyFire };
}

// ---- canopy dust -----------------------------------------------------------------------

export type Streaks = {
  group: Group;
  offset: ReturnType<typeof makeUniform>;
  glow: ReturnType<typeof makeUniform>;
  stretch: ReturnType<typeof makeUniform>;
};

const STREAK_SPAN = 60;
const STREAK_BACK = 14;

/** A sleeve of dust streaks that rides the camera; scroll rate and length are the felt airspeed. */
export function createStreaks(rng: Rng, colors: readonly Color[]): Streaks {
  const COUNT = 170;
  const positions: number[] = [];
  const z0: number[] = [];
  const dz: number[] = [];
  const tints: number[] = [];
  for (let i = 0; i < COUNT; i += 1) {
    const angle = rng() * Math.PI * 2;
    const radius = 2.6 + rng() * 13;
    const x = Math.cos(angle) * radius * 1.3;
    const y = Math.sin(angle) * radius;
    const start = rng() * STREAK_SPAN;
    const length = 0.5 + rng() * 1.1;
    const color = colors[Math.floor(rng() * colors.length)].clone().multiplyScalar(0.25 + rng() * 0.75);
    for (const delta of [0, length]) {
      positions.push(x, y, 0);
      z0.push(start);
      dz.push(delta);
      tints.push(color.r, color.g, color.b);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('z0', new Float32BufferAttribute(z0, 1));
  geometry.setAttribute('dz', new Float32BufferAttribute(dz, 1));
  geometry.setAttribute('color', new Float32BufferAttribute(tints, 3));

  const offset = makeUniform(0);
  const glow = makeUniform(0.3);
  const stretch = makeUniform(1);
  const material = new LineBasicNodeMaterial(additiveMaterialParameters({}));
  // Camera space looks down −Z: streaks are born far ahead and slide back past the canopy.
  const wrapped = attribute<'float'>('z0', 'float').add(offset).mod(STREAK_SPAN).sub(STREAK_SPAN - STREAK_BACK);
  material.positionNode = vec3(positionLocal.x, positionLocal.y, wrapped.sub(attribute<'float'>('dz', 'float').mul(stretch)));
  const envelope = smoothstep(float(-(STREAK_SPAN - STREAK_BACK)), float(-(STREAK_SPAN - STREAK_BACK) + 14), wrapped).mul(
    smoothstep(float(STREAK_BACK), float(STREAK_BACK - 8), wrapped),
  );
  material.colorNode = attribute<'vec3'>('color', 'vec3').mul(envelope).mul(glow);

  const lines = new LineSegments(geometry, material);
  lines.frustumCulled = false;
  lines.userData.raildIgnoreOcclusion = true;
  lines.raycast = () => {};
  const group = new Group();
  group.add(lines);
  return { group, offset, glow, stretch };
}
