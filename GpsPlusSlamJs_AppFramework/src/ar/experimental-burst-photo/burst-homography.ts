/**
 * EXPERIMENTAL burst photo merge: the plane projective transform
 * (homography) that maps a point of the reference frame to the point of a
 * burst frame showing the same scene, and the few operations the
 * registration and the warp need.
 *
 * Pixel coordinates as in `burst-image.ts`: pixel (i, j) has its centre at
 * (i + 0.5, j + 0.5), origin top left, y down.
 *
 * Sidecar: `burst-homography.ts.md`.
 */

import { invertTransform, type BurstTransform } from './burst-transform.js';

/**
 * Row-major 3 x 3 matrix [h0 .. h8]: a point (x, y) maps to
 * ((h0 x + h1 y + h2) / w, (h3 x + h4 y + h5) / w), w = h6 x + h7 y + h8.
 */
export type Homography = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

export const IDENTITY_HOMOGRAPHY: Homography = Object.freeze([
  1, 0, 0, 0, 1, 0, 0, 0, 1,
]);

/** Apply `h` to (x, y); a point on the line at infinity gives non-finite values. */
export function applyHomography(
  h: Homography,
  x: number,
  y: number
): [number, number] {
  const w = h[6] * x + h[7] * y + h[8];
  return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w];
}

/** The product `a * b`: apply `b` first, then `a`. */
export function multiplyHomography(a: Homography, b: Homography): Homography {
  const out: number[] = [];
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      out.push(
        a[r * 3]! * b[c]! +
          a[r * 3 + 1]! * b[3 + c]! +
          a[r * 3 + 2]! * b[6 + c]!
      );
    }
  }
  return normalizeHomography(out as unknown as Homography);
}

/** Scaled so that h8 is 1 (left alone when h8 is 0 or not finite). */
function normalizeHomography(h: Homography): Homography {
  const s = h[8];
  if (!(Number.isFinite(s) && s !== 0)) return h;
  return h.map((v) => v / s) as unknown as Homography;
}

/** The inverse, or `null` for a singular matrix. */
export function invertHomography(h: Homography): Homography | null {
  const [a, b, c, d, e, f, g, i, k] = h;
  const c0 = e * k - f * i;
  const c1 = -(d * k - f * g);
  const c2 = d * i - e * g;
  const det = a * c0 + b * c1 + c * c2;
  if (!(Math.abs(det) > 1e-15) || !Number.isFinite(det)) return null;
  const inv = [
    c0,
    -(b * k - c * i),
    b * f - c * e,
    c1,
    a * k - c * g,
    -(a * f - c * d),
    c2,
    -(a * i - b * g),
    a * e - b * d,
  ].map((v) => v / det);
  return normalizeHomography(inv as unknown as Homography);
}

/** A translation by (tx, ty). */
export function translationHomography(tx: number, ty: number): Homography {
  return [1, 0, tx, 0, 1, ty, 0, 0, 1];
}

/**
 * The homography from the reference to the frame for a `BurstTransform`
 * that maps the frame to the reference (about the centre of a `width` x
 * `height` image), so `applyHomography(result, applyTransform(t, p)) = p`.
 */
export function homographyFromTransform(
  frameToRef: BurstTransform,
  width: number,
  height: number
): Homography {
  const t = invertTransform(frameToRef);
  const cos = Math.cos(t.rotationRad);
  const sin = Math.sin(t.rotationRad);
  const cx = width / 2;
  const cy = height / 2;
  return [
    cos,
    -sin,
    cx + t.dx - cos * cx + sin * cy,
    sin,
    cos,
    cy + t.dy - sin * cx - cos * cy,
    0,
    0,
    1,
  ];
}

/**
 * The rigid `BurstTransform` (frame to reference) closest to `refToFrame`
 * at the image centre: the image of the frame centre gives the shift, the
 * image of a point a quarter width to its right the roll. For diagnostics
 * that speak in shifts; the merge uses the homography itself. `null` when
 * `refToFrame` is singular.
 */
export function transformFromHomography(
  refToFrame: Homography,
  width: number,
  height: number
): BurstTransform | null {
  const frameToRef = invertHomography(refToFrame);
  if (!frameToRef) return null;
  const cx = width / 2;
  const cy = height / 2;
  const [x0, y0] = applyHomography(frameToRef, cx, cy);
  const [x1, y1] = applyHomography(frameToRef, cx + width / 4, cy);
  const out = {
    dx: x0 - cx,
    dy: y0 - cy,
    rotationRad: Math.atan2(y1 - y0, x1 - x0),
  };
  return Object.values(out).every(Number.isFinite) ? out : null;
}

/**
 * Largest distance in pixels between where `a` and `b` send the four
 * corners of a `width` x `height` image: the error measure the
 * registration tests and the sweep use.
 */
export function cornerDistance(
  a: Homography,
  b: Homography,
  width: number,
  height: number
): number {
  let worst = 0;
  for (const [x, y] of [
    [0, 0],
    [width, 0],
    [0, height],
    [width, height],
  ] as const) {
    const [ax, ay] = applyHomography(a, x, y);
    const [bx, by] = applyHomography(b, x, y);
    worst = Math.max(worst, Math.hypot(ax - bx, ay - by));
  }
  return worst;
}
