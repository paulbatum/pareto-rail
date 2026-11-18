import { float, mix, screenUV, uniform, vec2, vec3, vec4 } from 'three/tsl';
import type { LevelPostColorNode, LevelPostComposeInput } from '../../../engine/types';

// Strandline's screen grade, driven per-frame by the visuals spine:
// - murk is how much water is between you and everything: a cool cast and a
//   little light falling off toward the bottom of the frame;
// - sick is the violet that presses in from the edges when something bites;
// - flash is sunlight: the white-gold bloom when the animal comes free.
export const murkUniform = uniform(0.6);
export const sickUniform = uniform(0);
export const flashUniform = uniform(0);

export function composeStrandlineOutput({ base }: LevelPostComposeInput): LevelPostColorNode {
  // Light comes from above: the top of the frame is a touch brighter and
  // warmer, the bottom a touch deeper. (screenUV.y runs top to bottom.)
  const fall = float(0.5).sub(screenUV.y);
  const grade = mix(vec3(1, 1, 1), vec3(0.9, 1.0, 1.07), murkUniform.clamp(0, 1).mul(0.7));
  const lit = float(1).add(fall.mul(0.2).mul(murkUniform.clamp(0, 1).mul(0.6).add(0.4)));
  let color = base.mul(vec4(grade.mul(lit), float(1)));

  const centered = screenUV.sub(vec2(0.5, 0.5));
  const edge = centered.length().mul(1.5).clamp(0, 1).pow(3.6);
  color = color.add(vec4(vec3(0.42, 0.08, 0.62).mul(edge).mul(sickUniform), float(0)));

  return color.add(vec4(vec3(1.0, 0.95, 0.72).mul(flashUniform), float(0)));
}
