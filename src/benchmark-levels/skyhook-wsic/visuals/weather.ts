import {
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  InstancedBufferAttribute,
  InstancedMesh,
  LineSegments,
  Matrix4,
  PlaneGeometry,
  Quaternion,
  Vector3,
} from 'three';
import { LineBasicNodeMaterial, MeshBasicNodeMaterial } from 'three/webgpu';
import { attribute, float, mix, mx_noise_float, positionLocal, smoothstep, uniform, uv, vec3 } from 'three/tsl';
import type { Rng } from '../../../engine/rng';

// Leaf: things the climb falls through. Everything here lives in rig space
// (x right, y toward the camera side, -z up the tether) and scrolls down past
// the rig as the climb distance grows. Callers own counts, colours, amounts.

export type StreakFieldOptions = {
  count: number;
  /** Inner / outer radius of the cylinder the streaks fall through. */
  radius: readonly [number, number];
  /** Height of the wrapped column and how much of it sits below the origin. */
  span: number;
  below: number;
  /** Sideways lean per metre of fall (wind). */
  slant: number;
  /** Centre of the cylinder in rig space (x, y). */
  center?: readonly [number, number];
};

/**
 * Falling line streaks (rain, ice, sparks). Each streak is a two-vertex line
 * whose head/tail gap is `length`; `offset` is metres climbed and wraps every
 * streak down through the column.
 */
export function createStreakField(rng: Rng, options: StreakFieldOptions) {
  const offset = uniform(0);
  const length = uniform(2);
  const opacity = uniform(1);
  const color = uniform(new Vector3(1, 1, 1));

  const positions: number[] = [];
  const seeds: number[] = [];
  const tails: number[] = [];
  const shades: number[] = [];
  const cx = options.center?.[0] ?? 0;
  const cy = options.center?.[1] ?? 0;
  for (let i = 0; i < options.count; i += 1) {
    const angle = rng() * Math.PI * 2;
    const radius = Math.sqrt(options.radius[0] ** 2 + rng() * (options.radius[1] ** 2 - options.radius[0] ** 2));
    const x = cx + Math.cos(angle) * radius;
    const y = cy + Math.sin(angle) * radius;
    const seed = rng() * options.span;
    const shade = 0.35 + rng() * 0.65;
    for (const tail of [0, 1]) {
      positions.push(x, y, 0);
      seeds.push(seed);
      tails.push(tail);
      shades.push(shade);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('seed', new Float32BufferAttribute(seeds, 1));
  geometry.setAttribute('tail', new Float32BufferAttribute(tails, 1));
  geometry.setAttribute('shade', new Float32BufferAttribute(shades, 1));

  const material = new LineBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false });
  // +z is down the tether: a streak's fall position grows with the climb.
  const fall = attribute<'float'>('seed', 'float').add(offset).mod(options.span).sub(options.span - options.below);
  const along = fall.sub(attribute<'float'>('tail', 'float').mul(length));
  material.positionNode = vec3(positionLocal.x.add(along.mul(options.slant)), positionLocal.y, along);
  const envelope = smoothstep(float(-(options.span - options.below)), float(-(options.span - options.below) * 0.7), fall)
    .mul(smoothstep(float(options.below), float(options.below * 0.6), fall));
  material.colorNode = color;
  material.opacityNode = envelope.mul(opacity).mul(attribute<'float'>('shade', 'float'));

  const lines = new LineSegments(geometry, material);
  lines.frustumCulled = false;
  return { lines, offset, length, opacity, color };
}

export type PuffSpec = {
  /** Rig-space x / y of the puff's column. */
  x: number;
  y: number;
  /** Height in climb metres at which the puff sits (absolute), or its phase in a wrapped band. */
  height: number;
  width: number;
  tall: number;
  shade: number;
};

export type PuffFieldOptions = {
  specs: PuffSpec[];
  /** When set, puffs wrap within a band of this height around the rig instead of sitting at fixed climb heights. */
  wrap?: { span: number; below: number };
};

/**
 * Soft camera-facing cloud quads. `update` places each one from the climb
 * distance, stretches it along the fall direction by `stretch`, and faces it
 * at the camera.
 */
export function createPuffField(options: PuffFieldOptions) {
  const opacity = uniform(1);
  const lit = uniform(new Vector3(1, 1, 1));
  const shadow = uniform(new Vector3(0.5, 0.5, 0.5));

  const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide });
  const centered = uv().sub(0.5).mul(2);
  const falloff = float(1).sub(centered.length()).clamp(0, 1);
  const shade = attribute<'float'>('puffShade', 'float');
  // Billowed edge: a noise field per puff eats into the round falloff.
  const billow = mx_noise_float(vec3(centered.mul(2.3).add(shade.mul(37)), shade.mul(11))).mul(0.5).add(0.5);
  const body = smoothstep(float(0.12), float(0.7), falloff.mul(billow.mul(1.0).add(0.5)));
  // Lit from above: the top of each puff takes the key colour, the belly the shadow.
  const tone = smoothstep(float(-0.55), float(0.75), centered.y.add(billow.sub(0.5).mul(1.3))).mul(shade.mul(0.4).add(0.6));
  material.colorNode = mix(shadow, lit, tone);
  material.opacityNode = body.mul(opacity);

  const count = options.specs.length;
  const mesh = new InstancedMesh(new PlaneGeometry(1, 1), material, count);
  const shades = new Float32Array(count);
  options.specs.forEach((spec, index) => {
    shades[index] = spec.shade;
  });
  mesh.geometry.setAttribute('puffShade', new InstancedBufferAttribute(shades, 1));
  mesh.frustumCulled = false;
  mesh.userData.raildIgnoreOcclusion = true;

  const matrix = new Matrix4();
  const position = new Vector3();
  const scale = new Vector3();

  function update(climbed: number, stretch: number, facing: Quaternion) {
    for (let i = 0; i < count; i += 1) {
      const spec = options.specs[i];
      let up: number;
      if (options.wrap) {
        const span = options.wrap.span;
        const fall = (((spec.height + climbed) % span) + span) % span;
        up = span - options.wrap.below - fall;
      } else {
        up = spec.height - climbed;
      }
      position.set(spec.x, spec.y, -up);
      scale.set(spec.width, spec.tall * stretch, 1);
      matrix.compose(position, facing, scale);
      mesh.setMatrixAt(i, matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  return { mesh, opacity, lit, shadow, update };
}
