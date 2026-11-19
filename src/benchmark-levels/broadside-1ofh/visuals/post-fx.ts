import { float, uniform, vec3, vec4 } from 'three/tsl';
import type { LevelPostColorNode, LevelPostComposeInput } from '../../../engine/types';

// Broadside screen-space accents (keeps engine global motion blur + bloom intact):
// - goldFlash: warm nebula-gold/cyan surge on broadside salvos, shield shatter, and flagship detonation
// - damageFlash: crimson hull-impact pulse when a hostile bolt hits
export const goldFlashUniform = uniform(0);
export const cyanFlashUniform = uniform(0);
export const damageFlashUniform = uniform(0);

export function composeBroadsideOutput({ base, screenUV }: LevelPostComposeInput): LevelPostColorNode {
  const centered = screenUV.sub(0.5);
  const edge = centered.dot(centered).mul(4.0).clamp(0, 1);

  const goldLift = vec3(1.0, 0.72, 0.34).mul(goldFlashUniform);
  const cyanLift = vec3(0.28, 0.88, 1.0).mul(cyanFlashUniform);
  const crimsonEdge = vec3(1.0, 0.14, 0.24).mul(damageFlashUniform).mul(edge.mul(0.85).add(0.15));

  return base.add(vec4(goldLift.add(cyanLift).add(crimsonEdge), float(0)));
}
