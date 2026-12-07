/**
 * EXPERIMENTAL burst photo merge: the 2D rigid transform that places one
 * burst frame in the coordinates of another.
 *
 * Sidecar: `burst-transform.ts.md`.
 */

/**
 * Maps a pixel coordinate p of one frame to `R(rotationRad) (p - c) + c + d`
 * in the target frame, with c the image centre and d = (dx, dy). Image
 * coordinates: y down, so a positive angle turns clockwise on screen.
 */
export interface BurstTransform {
  readonly dx: number;
  readonly dy: number;
  readonly rotationRad: number;
}

export const IDENTITY_TRANSFORM: BurstTransform = Object.freeze({
  dx: 0,
  dy: 0,
  rotationRad: 0,
});

/** Apply `t` to the point (x, y), rotating about (cx, cy). */
export function applyTransform(
  t: BurstTransform,
  x: number,
  y: number,
  cx: number,
  cy: number
): [number, number] {
  if (t.rotationRad === 0) return [x + t.dx, y + t.dy];
  const cos = Math.cos(t.rotationRad);
  const sin = Math.sin(t.rotationRad);
  const px = x - cx;
  const py = y - cy;
  return [cos * px - sin * py + cx + t.dx, sin * px + cos * py + cy + t.dy];
}

function rotate(x: number, y: number, angle: number): [number, number] {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return [cos * x - sin * y, sin * x + cos * y];
}

/** The inverse transform (about the same centre). */
export function invertTransform(t: BurstTransform): BurstTransform {
  const [x, y] = rotate(t.dx, t.dy, -t.rotationRad);
  return { dx: -x, dy: -y, rotationRad: -t.rotationRad };
}

/**
 * The transform from `frame` to `reference` when both are given against a
 * common frame: `inverse(toCommonRef) after toCommonFrame`.
 */
export function relativeTransform(
  toCommonFrame: BurstTransform,
  toCommonRef: BurstTransform
): BurstTransform {
  const [x, y] = rotate(
    toCommonFrame.dx - toCommonRef.dx,
    toCommonFrame.dy - toCommonRef.dy,
    -toCommonRef.rotationRad
  );
  return {
    dx: x,
    dy: y,
    rotationRad: toCommonFrame.rotationRad - toCommonRef.rotationRad,
  };
}
