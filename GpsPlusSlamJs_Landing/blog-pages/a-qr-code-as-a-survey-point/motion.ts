// Small rules of movement.

export const clamp = (v: number, a: number, b: number): number =>
  Math.min(b, Math.max(a, v));
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
export const ease = (t: number): number => t * t * (3 - 2 * t);

/** Below this a movement is over. */
const CLOSE = 0.0005;

/** One step of a movement that starts fast and arrives softly. */
export const glide = (
  from: number,
  to: number,
  dt: number,
  speed: number,
): number =>
  Math.abs(to - from) < CLOSE
    ? to
    : from + (to - from) * (1 - Math.exp(-dt * speed));
