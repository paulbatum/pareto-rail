import { MathUtils, Vector3 } from 'three';

const TAU = Math.PI * 2;

export const BELL_RADIUS = 29;
export const CROWN = new Vector3(-1.4, -3.7, -0.2);

export type Strand = {
  angle: number;
  root: number;
  length: number;
  phase: number;
  width: number;
  ribbon: boolean;
};

export const STRANDS: Strand[] = Array.from({ length: 54 }, (_, index) => {
  const ribbon = index < 9;
  const outer = index >= 30;
  const phase = index * 2.3999632;
  return {
    angle: ribbon ? index * TAU / 9 : phase,
    root: ribbon ? 6 + index % 3 * 2.2 : outer ? 24 + 2.4 * Math.sin(phase) : 6 + 17 * Math.sqrt((index - 8) / 22),
    length: (ribbon ? 67 : outer ? 88 : 92) + 17 * (0.5 + 0.5 * Math.sin(phase * 2.16)),
    phase,
    width: ribbon ? 1.2 + 0.3 * Math.sin(phase) : 0.24 + 0.17 * (0.5 + 0.5 * Math.sin(phase * 1.7)),
    ribbon,
  };
});

export function strandPoint(strand: Strand, depth: number, result = new Vector3()) {
  const { angle, root, length, phase, ribbon } = strand;
  const curl = depth * (0.38 + 0.29 * Math.sin(phase)) + Math.sin(depth * 5 + phase) * depth * 0.32;
  const swell = Math.sin(depth * 8.1 + phase) * (ribbon ? 5.7 : 3.4) * Math.sin(depth * 2.1);
  const radius = root + depth * (ribbon ? 7 : 10) + swell;
  result.set(
    Math.cos(angle + curl) * radius + 9 * depth * depth,
    -1.8 - length * depth,
    Math.sin(angle + curl) * radius + 4 * Math.sin(depth * 4) + 10 * depth * depth,
  );
  const corridor = (1 - MathUtils.smoothstep(Math.abs(result.x - 1), 2.0, 8.2))
    * (1 - MathUtils.smoothstep(depth, 0.11, 0.27)) * MathUtils.smoothstep(result.z, 1.7, 8);
  result.x += (Math.cos(angle) < 0 ? -1 : 1) * corridor * (ribbon ? 9.2 : 6.2);
  return result;
}

export function nearestStrand(point: Vector3) {
  const candidate = new Vector3();
  const closest = new Vector3();
  let distance = Infinity;
  let strandIndex = 0;
  let depthOnStrand = 0;
  for (const [index, strand] of STRANDS.entries()) {
    const depth = MathUtils.clamp((-point.y - 1.8) / strand.length, 0.02, 0.97);
    strandPoint(strand, depth, candidate);
    const d = candidate.distanceToSquared(point);
    if (d < distance) {
      distance = d;
      closest.copy(candidate);
      strandIndex = index;
      depthOnStrand = depth;
    }
  }
  return { point: closest, strandIndex, depthOnStrand };
}
