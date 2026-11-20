import { uniform, vec4 } from 'three/tsl';
import { Vector3 } from 'three';
import type { LevelPostColorNode, LevelPostComposeInput } from '../../../engine/types';

// Screen flash, written by the visual spine: the white-out inside the cloud
// deck, lightning, hull hits, and the Breaker's death. Added over the engine
// frame so bloom and motion blur stay engine-owned.
export const flashColor = uniform(new Vector3(1, 1, 1));
export const flashAmount = uniform(0);

export function composeSkyhookOutput({ base }: LevelPostComposeInput): LevelPostColorNode {
  return base.add(vec4(flashColor.mul(flashAmount), 0));
}
