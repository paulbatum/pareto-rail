import { Vector3 } from 'three';
import { float, step, uniform, vec2, vec3, vec4 } from 'three/tsl';
import type { LevelPostColorNode, LevelPostComposeInput } from '../../../engine/types';

// Broadside screen effects, written every frame by the runtime:
// - flash: muzzle light, detonations, the catapult — tinted per event;
// - damage: crimson pressing in from the frame edge when the hull is hit;
// - letterbox: the pull-out is a film shot, and gets film bars.
export const flashUniform = uniform(0);
export const flashColorUniform = uniform(new Vector3(0.6, 0.9, 1));
export const damageUniform = uniform(0);
export const letterboxUniform = uniform(0);

export function composeBroadsideOutput({ base, screenUV }: LevelPostComposeInput): LevelPostColorNode {
  let color = base.add(vec4(flashColorUniform.mul(flashUniform), float(0)));

  const centered = screenUV.sub(vec2(0.5, 0.5));
  const edge = centered.length().mul(1.5).clamp(0, 1).pow(4);
  color = color.add(vec4(vec3(1.0, 0.04, 0.1).mul(edge).mul(damageUniform).mul(0.55), float(0)));

  const bar = letterboxUniform.mul(0.11);
  const open = step(bar, screenUV.y).mul(step(screenUV.y, float(1).sub(bar)));
  return color.mul(vec4(open, open, open, float(1)));
}
