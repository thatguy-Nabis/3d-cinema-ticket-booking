import * as THREE from 'three';

export const NEUTRAL_SCREEN_FALLBACK = new THREE.Color('#e8e8ee');

const _hsl = { h: 0, s: 0, l: 0 };

/**
 * Converts a normalized [0..1] sRGB frame average into a saturation-clamped
 * screen-bounce color blended 40% toward neutral white so rich screen hues
 * tint nearby surfaces softly without casting a monochrome wash across the hall.
 */
export function computeScreenBounceColor(
  r: number,
  g: number,
  b: number,
  target: THREE.Color,
): THREE.Color {
  target.setRGB(
    THREE.MathUtils.clamp(r, 0, 1),
    THREE.MathUtils.clamp(g, 0, 1),
    THREE.MathUtils.clamp(b, 0, 1),
    THREE.SRGBColorSpace,
  );

  target.getHSL(_hsl);
  _hsl.s = Math.min(_hsl.s, 0.45);
  _hsl.l = THREE.MathUtils.clamp(_hsl.l, 0.28, 0.78);
  target.setHSL(_hsl.h, _hsl.s, _hsl.l);
  target.lerp(NEUTRAL_SCREEN_FALLBACK, 0.4);
  return target;
}
