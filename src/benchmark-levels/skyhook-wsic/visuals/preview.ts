import { Color, Group, HemisphereLight, DirectionalLight } from 'three';
import { createBreakerBody } from './breaker-body';
import { createEnemyKit } from './enemies';
import { createClimberCar } from './hardware';
import { createLetterMesh } from './letters';
import { BONE, CARBON, EYE_HOT, GUNMETAL, HAZARD, HAZARD_HOT, hdr, HULL_WHITE, LAMP_WARM, PANEL_GREY, TILE_WHITE, WRECK_DARK, WRECK_RED, WRECK_RUST } from './palette';

// Dev aid for `npm run snapshot`: one lit model per call, e.g.
//   npm run snapshot -- --module src/benchmark-levels/skyhook-wsic/visuals/preview.ts --export createPreview --args '["kite"]'
export function createPreview(kind = 'kite') {
  const group = new Group();
  const hemisphere = new HemisphereLight(0x9cc4f0, 0x8090a0, 1.4);
  const sun = new DirectionalLight(0xffffff, 3);
  sun.position.set(3, 5, 4);
  group.add(hemisphere, sun);

  const kit = createEnemyKit({
    red: WRECK_RED, rust: WRECK_RUST, dark: WRECK_DARK, bone: BONE, gunmetal: GUNMETAL, tile: TILE_WHITE,
    eye: hdr(EYE_HOT, 2.6), eyeDim: hdr(EYE_HOT, 0.35), gas: hdr(HULL_WHITE, 1.2), coreHot: hdr(HAZARD_HOT, 1.25),
  });
  if (kind === 'breaker-body') {
    const body = createBreakerBody({ red: WRECK_RED, rust: WRECK_RUST, dark: WRECK_DARK, bone: BONE, eye: hdr(EYE_HOT, 2.4), torch: hdr(HAZARD_HOT, 1.6) });
    body.pose({ yaw: 0, stepPhase: 0.2, stepIndex: 0, clampAlive: [true, true, true, false], clampRadius: 19, clampDrop: 8, jaw: 1, heat: 1, time: 0 });
    group.add(body.group);
  } else if (kind === 'car') {
    group.add(createClimberCar({ white: HULL_WHITE, grey: PANEL_GREY, carbon: CARBON, hazard: HAZARD, radiator: new Color(0x1f2c3d), lamp: hdr(LAMP_WARM, 1.5), beacon: hdr(HAZARD_HOT, 2.4) }).group);
  } else if (kind === 'letter') {
    group.add(createLetterMesh('R', { plate: CARBON, frame: PANEL_GREY, tileOff: new Color(0x2c3138), tileOn: hdr(HULL_WHITE, 1.05), hazard: HAZARD }));
  } else {
    const factories: Record<string, () => Group> = {
      kite: kit.createKite, spinner: kit.createSpinner, latcher: kit.createLatcher, picker: kit.createPicker,
      bolt: kit.createBolt, clamp: kit.createClamp, core: kit.createCore,
    };
    group.add((factories[kind] ?? kit.createKite)());
  }
  return group;
}
