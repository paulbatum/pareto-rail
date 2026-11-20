import { BoxGeometry, BufferGeometry, CircleGeometry, Color, Group, Mesh, MeshBasicMaterial, RingGeometry } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Leaf: the player's own graphics — gunsight, lock brackets, threat diamonds,
// tracer rounds. All of it is drawn light-over-dark (a carbon keyline under a
// pale stroke) because the backdrop runs from white cloud to black sky.

export type MarkerColors = {
  stroke: Color;
  keyline: Color;
  accent: Color;
  warn: Color;
  tracer: Color;
  tracerCore: Color;
};

function merged(parts: BufferGeometry[]) {
  const geometry = mergeGeometries(parts, false);
  for (const part of parts) part.dispose();
  return geometry;
}

/** Four corner brackets of a unit square (half-size 1), with the given stroke width. */
function cornerBrackets(arm: number, width: number, z: number) {
  const parts: BufferGeometry[] = [];
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      parts.push(new BoxGeometry(arm, width, 0.01).translate(sx * (1 - arm / 2), sy * 1, z));
      parts.push(new BoxGeometry(width, arm, 0.01).translate(sx * 1, sy * (1 - arm / 2), z));
    }
  }
  return merged(parts);
}

const overlay = (color: Color, order: number) => {
  const material = new MeshBasicMaterial({ color, depthTest: false, depthWrite: false, transparent: true });
  material.userData.order = order;
  return material;
};

export function createMarkerKit(colors: MarkerColors) {
  const bracketStroke = cornerBrackets(0.55, 0.09, 0.01);
  const bracketKey = cornerBrackets(0.62, 0.19, 0);
  const pipGeometry = new BoxGeometry(0.2, 0.2, 0.01);
  const pipKeyGeometry = new BoxGeometry(0.3, 0.3, 0.01);
  const diamondStroke = new RingGeometry(1.0, 1.12, 4);
  const diamondKey = new RingGeometry(0.95, 1.2, 4);

  // ---- lock bracket ---------------------------------------------------------------
  function createLockBracket() {
    const group = new Group();
    const keyMaterial = overlay(colors.keyline, 20);
    const strokeMaterial = overlay(colors.stroke, 21);
    const frame = new Group();
    const key = new Mesh(bracketKey, keyMaterial);
    const stroke = new Mesh(bracketStroke, strokeMaterial);
    key.renderOrder = 20;
    stroke.renderOrder = 21;
    frame.add(key, stroke);
    group.add(frame);
    const pips: Group[] = [];
    const pipMaterial = overlay(colors.accent, 22);
    for (let i = 0; i < 6; i += 1) {
      const pip = new Group();
      const keyPip = new Mesh(pipKeyGeometry, keyMaterial);
      const litPip = new Mesh(pipGeometry, pipMaterial);
      keyPip.renderOrder = 20;
      litPip.renderOrder = 22;
      litPip.position.z = 0.01;
      pip.add(keyPip, litPip);
      pip.visible = false;
      group.add(pip);
      pips.push(pip);
    }
    group.userData.frame = frame;
    group.userData.pips = pips;
    group.userData.stroke = strokeMaterial;
    group.userData.pipMaterial = pipMaterial;
    group.userData.raildIgnoreOcclusion = true;
    return group;
  }

  // ---- threat diamond: "this one is going for the car / for you" -----------------------
  const warnMaterial = overlay(colors.warn, 18);
  const warnKeyMaterial = overlay(colors.keyline, 17);
  warnKeyMaterial.opacity = 0.6;
  function createThreatMarker() {
    const group = new Group();
    const key = new Mesh(diamondKey, warnKeyMaterial);
    const stroke = new Mesh(diamondStroke, warnMaterial);
    key.renderOrder = 17;
    stroke.renderOrder = 18;
    stroke.position.z = 0.01;
    group.add(key, stroke);
    group.userData.raildIgnoreOcclusion = true;
    return group;
  }

  // ---- gunsight ------------------------------------------------------------------------
  function createReticle() {
    const group = new Group();
    const key = overlay(colors.keyline, 30);
    key.opacity = 0.75;
    const stroke = overlay(colors.stroke, 31);
    const accent = overlay(colors.accent, 32);

    const ringKey = new Mesh(new RingGeometry(0.5, 0.66, 48), key);
    const ring = new Mesh(new RingGeometry(0.55, 0.61, 48), stroke);
    ring.position.z = 0.01;
    const dotKey = new Mesh(new CircleGeometry(0.1, 16), key);
    const dot = new Mesh(new CircleGeometry(0.055, 16), stroke);
    dot.position.z = 0.01;
    ringKey.renderOrder = 30;
    dotKey.renderOrder = 30;
    ring.renderOrder = 31;
    dot.renderOrder = 31;

    // Range ticks at the compass points, like a mechanical sight.
    const ticks = new Group();
    const tickKey: BufferGeometry[] = [];
    const tickStroke: BufferGeometry[] = [];
    for (let i = 0; i < 4; i += 1) {
      const angle = (i * Math.PI) / 2;
      tickKey.push(new BoxGeometry(0.42, 0.13, 0.01).rotateZ(angle).translate(Math.cos(angle) * 0.92, Math.sin(angle) * 0.92, 0));
      tickStroke.push(new BoxGeometry(0.34, 0.05, 0.01).rotateZ(angle).translate(Math.cos(angle) * 0.92, Math.sin(angle) * 0.92, 0.01));
    }
    const ticksKey = new Mesh(merged(tickKey), key);
    const ticksStroke = new Mesh(merged(tickStroke), stroke);
    ticksKey.renderOrder = 30;
    ticksStroke.renderOrder = 31;
    ticks.add(ticksKey, ticksStroke);

    // Six charge segments around the ring: one per lock.
    const charge: Mesh[] = [];
    for (let i = 0; i < 6; i += 1) {
      const start = Math.PI / 2 - (i + 1) * (Math.PI / 3) + 0.07;
      const segment = new Mesh(new RingGeometry(0.7, 0.82, 10, 1, start, Math.PI / 3 - 0.14), accent);
      segment.position.z = 0.02;
      segment.renderOrder = 32;
      segment.visible = false;
      charge.push(segment);
    }
    const chargeKey = new Mesh(new RingGeometry(0.67, 0.85, 48), key);
    chargeKey.renderOrder = 30;
    chargeKey.visible = false;

    group.add(ringKey, ring, dotKey, dot, ticks, chargeKey, ...charge);
    group.userData.ticks = ticks;
    group.userData.charge = charge;
    group.userData.chargeKey = chargeKey;
    group.userData.accent = accent;
    group.userData.stroke = stroke;
    group.userData.raildIgnoreOcclusion = true;
    return group;
  }

  // ---- tracer round: a hot slug with a short burning tail, flying along +Z ----------------
  const slug = new BoxGeometry(0.11, 0.11, 0.9);
  const tail = new BoxGeometry(0.2, 0.2, 1.7).translate(0, 0, -1.1);
  const slugMaterial = new MeshBasicMaterial({ color: colors.tracerCore });
  const tailMaterial = new MeshBasicMaterial({ color: colors.tracer, transparent: true, opacity: 0.55, depthWrite: false });
  function createTracer() {
    const group = new Group();
    group.add(new Mesh(tail, tailMaterial), new Mesh(slug, slugMaterial));
    return group;
  }

  return { createLockBracket, createThreatMarker, createReticle, createTracer, warnMaterial };
}

export type MarkerKit = ReturnType<typeof createMarkerKit>;
