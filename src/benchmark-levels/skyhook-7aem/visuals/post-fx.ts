import { float, length, mix, smoothstep, uniform, vec2, vec3, vec4 } from 'three/tsl';
import type { LevelPostColorNode, LevelPostComposeInput } from '../../../engine/types';

// Subtle atmospheric & cockpit feedback overlays:
// - cloudMistUniform: sunlit mist veil during the cloud-deck breakthrough;
// - flashUniform: brief warm tungsten glint on major structural breaks;
// - damageUniform: tactical red edge-vignette pulse on climber car / hull impact.
export const cloudMistUniform = uniform(0);
export const flashUniform = uniform(0);
export const damageUniform = uniform(0);

export function composeSkyhookOutput({ base, screenUV }: LevelPostComposeInput): LevelPostColorNode {
  const mistColor = vec4(0.88, 0.94, 0.99, float(1));
  const withMist = mix(base, mistColor, cloudMistUniform.clamp(0, 0.34));

  const distFromCenter = length(screenUV.sub(vec2(0.5, 0.5)));
  const edgeMask = smoothstep(float(0.28), float(0.72), distFromCenter);

  const flash = vec3(1.0, 0.93, 0.80).mul(flashUniform);
  const dmg = vec3(0.95, 0.14, 0.06).mul(damageUniform.mul(edgeMask));
  return withMist.add(vec4(flash.add(dmg), float(0)));
}
