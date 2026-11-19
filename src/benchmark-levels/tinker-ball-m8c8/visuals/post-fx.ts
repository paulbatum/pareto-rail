import { float, uniform, vec3, vec4 } from 'three/tsl';
import type { LevelPostColorNode, LevelPostComposeInput } from '../../../engine/types';

export const rescueFlashUniform = uniform(0);
export const glueSplatterUniform = uniform(0);

export function composeTinkerBallOutput({ base, screenUV }: LevelPostComposeInput): LevelPostColorNode {
  const centered = screenUV.sub(0.5);
  const edgeMask = centered.dot(centered).mul(4.0).clamp(0, 1);

  const goldFlash = vec3(1.0, 0.88, 0.56).mul(rescueFlashUniform);
  const darkTint = vec3(0.18, 0.04, 0.14).mul(glueSplatterUniform.mul(edgeMask));

  return base.add(vec4(goldFlash, float(0))).sub(vec4(darkTint, float(0)));
}
