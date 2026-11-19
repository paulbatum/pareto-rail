import { float, length, smoothstep, time, uniform, vec2, vec3, vec4 } from 'three/tsl';
import type { LevelPostColorNode, LevelPostComposeInput } from '../../../engine/types';

// Strandline screen-space underwater effects, driven per-frame by visuals/index.ts:
// - causticStrength: gentle overhead sunlit water caustics shimmer (stronger near the sunlit bell & finale)
// - healFlash: luminous emerald-gold wash when webbing dies back or Parent Organism is torn loose
// - stingFlash: brief sickly-violet edge flash on player hull damage
export const causticUniform = uniform(0.22);
export const healFlashUniform = uniform(0);
export const stingFlashUniform = uniform(0);

export function composeStrandlineOutput({ base, screenUV }: LevelPostComposeInput): LevelPostColorNode {
  // Subtle sunlit water caustic bands near the upper frame.
  const upperMask = smoothstep(float(0.18), float(0.96), screenUV.y);
  const waveA = screenUV.x.mul(16).add(screenUV.y.mul(7)).add(time.mul(0.85)).sin();
  const waveB = screenUV.x.mul(27).sub(screenUV.y.mul(11)).sub(time.mul(1.15)).sin();
  const causticPattern = waveA.mul(waveB).mul(0.5).add(0.5).pow(3.0);
  const causticTint = vec3(0.32, 0.92, 0.78).mul(causticPattern.mul(upperMask).mul(causticUniform).mul(0.085));

  // Bioluminescent emerald-gold cleansing flash.
  const healTint = vec3(0.42, 0.98, 0.68).mul(healFlashUniform.mul(0.34));

  // Sickly-violet peripheral sting on hull hit.
  const edgeDist = length(screenUV.sub(vec2(0.5, 0.5)));
  const edgeMask = smoothstep(float(0.24), float(0.72), edgeDist);
  const stingTint = vec3(0.78, 0.16, 0.95).mul(edgeMask.mul(stingFlashUniform).mul(0.65));

  return base.add(vec4(causticTint.add(healTint).add(stingTint), float(0)));
}
