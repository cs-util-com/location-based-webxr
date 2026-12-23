// How a sweep over the picture turns into depth readings, without a browser.

/** The scanned area around the finger, in pixels: a phone held upright. */
export function finderSize(stageHeight: number): { w: number; h: number } {
  const h = Math.min(stageHeight * 0.4, 230);
  return { w: h * 0.74, h };
}

export interface Reading {
  /** where to read, as a share of the picture */
  readonly u: number;
  readonly v: number;
  /** how many distances to read around that point */
  readonly rays: number;
}

/** pixels between two readings; a cube is hit several times on the way */
const SPACING = 26;
const MOST = 12;

/**
 * The readings on the way from one point of the picture to the next. A quick
 * finger reports few points, so the way between them is filled in.
 */
export function readingsBetween(
  [u0, v0]: readonly [number, number],
  [u1, v1]: readonly [number, number],
  w: number,
  h: number,
): Reading[] {
  const way = Math.hypot((u1 - u0) * w, (v1 - v0) * h);
  const n = Math.min(Math.max(1, Math.ceil(way / SPACING)), MOST);
  return Array.from({ length: n }, (_, k) => ({
    u: u0 + ((u1 - u0) * (k + 1)) / n,
    v: v0 + ((v1 - v0) * (k + 1)) / n,
    rays: n > 3 ? 180 : 260,
  }));
}

/** Slow at both ends. 0 to 1 in, 0 to 1 out. */
export const ease = (k: number): number => {
  const t = Math.min(Math.max(k, 0), 1);
  return t * t * (3 - 2 * t);
};

/**
 * Size of a cube that pops up at `k` of its way: it overshoots a little, like a
 * block being pressed into place.
 */
export function popIn(k: number): number {
  if (k <= 0) {
    return 0;
  }
  const q = k - 1;
  return k >= 1 ? 1 : 1 + 2.9 * q * q * q + 1.9 * q * q;
}
