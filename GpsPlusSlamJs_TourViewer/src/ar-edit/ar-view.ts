/**
 * Where a point of the world is drawn on the phone's screen, and back: the
 * ground under a screen point, and the lift that brings a point to a screen
 * height. Pure: the camera comes in as numbers, so the gestures can be tested
 * without three.js or a phone.
 *
 * @see ar-view.ts.md
 */
import type {
  GroundSpot,
  ScreenPoint,
  WorldPoint,
} from "../editor3d/gizmo-maths.js";

/** What the phone sees in a frame. World: x east, y up, z south (m). */
export interface ArView {
  /** Projection times view matrix, column-major (three's `elements`). */
  readonly viewProjection: readonly number[];
  readonly eye: WorldPoint;
  /** The screen, in CSS px. */
  readonly widthPx: number;
  readonly heightPx: number;
}

/** Nearest a point may come to the camera's plane (m) and still count as
 *  seen: closer, a pixel means almost nothing. */
const MIN_DEPTH_M = 0.1;

interface Clip {
  readonly x: number;
  readonly y: number;
  readonly w: number;
}

function clipOf(view: ArView, p: WorldPoint, w1: 0 | 1): Clip {
  const m = view.viewProjection;
  const row = (i: number) =>
    m[i]! * p.x + m[i + 4]! * p.y + m[i + 8]! * p.z + m[i + 12]! * w1;
  return { x: row(0), y: row(1), w: row(3) };
}

/** Where `p` is drawn (CSS px, y down); null within 10 cm of the camera's
 *  plane or behind it. May lie outside the screen. */
export function projectToScreen(
  view: ArView,
  p: WorldPoint,
): ScreenPoint | null {
  const c = clipOf(view, p, 1);
  if (c.w < MIN_DEPTH_M) return null;
  return {
    x: ((c.x / c.w + 1) / 2) * view.widthPx,
    y: ((1 - c.y / c.w) / 2) * view.heightPx,
  };
}

/** The metres a pixel covers one metre in front of the camera: also the scale
 *  per pixel of a sprite that keeps its size on the screen. */
export function metresPerPxAtOneM(view: ArView): number {
  const m = view.viewProjection;
  // The view's rotation keeps lengths, so the projection's own factor is
  // the length of the row that makes the screen's y.
  return 2 / (Math.hypot(m[1]!, m[5]!, m[9]!) * view.heightPx);
}

/** The metres a pixel covers at `p`, across the line of sight; null where
 *  `projectToScreen` is. */
export function metresPerPxAt(view: ArView, p: WorldPoint): number | null {
  const depth = clipOf(view, p, 1).w;
  return depth < MIN_DEPTH_M ? null : depth * metresPerPxAtOneM(view);
}

/** The point drawn `by` px from `p` (y down) and as deep in the view; null
 *  where `projectToScreen` is. */
export function beside(
  view: ArView,
  p: WorldPoint,
  by: ScreenPoint,
): WorldPoint | null {
  const metresPerPx = metresPerPxAt(view, p);
  if (metresPerPx === null) return null;
  const m = view.viewProjection;
  const axis = (i: 0 | 1, px: number) => {
    const length = Math.hypot(m[i]!, m[i + 4]!, m[i + 8]!);
    const k = (px * metresPerPx) / length;
    return { x: m[i]! * k, y: m[i + 4]! * k, z: m[i + 8]! * k };
  };
  const right = axis(0, by.x);
  const up = axis(1, -by.y);
  return {
    x: p.x + right.x + up.x,
    y: p.y + right.y + up.y,
    z: p.z + right.z + up.z,
  };
}

/** The distance from the viewer to a spot, over the ground (m). */
export const groundDistanceM = (view: ArView, spot: GroundSpot): number =>
  Math.hypot(spot.x - view.eye.x, spot.z - view.eye.z);

/**
 * The spot of the plane `y = groundY` that is drawn at `at`; null at or above
 * the horizon and farther than `maxM` from the viewer.
 */
export function groundUnder(
  view: ArView,
  at: ScreenPoint,
  groundY: number,
  maxM: number,
): GroundSpot | null {
  const m = view.viewProjection;
  const nx = (2 * at.x) / view.widthPx - 1;
  const ny = 1 - (2 * at.y) / view.heightPx;
  // clip.x = nx * clip.w and clip.y = ny * clip.w: two lines in x and z.
  const a1 = m[0]! - nx * m[3]!;
  const b1 = m[8]! - nx * m[11]!;
  const c1 = nx * (m[7]! * groundY + m[15]!) - (m[4]! * groundY + m[12]!);
  const a2 = m[1]! - ny * m[3]!;
  const b2 = m[9]! - ny * m[11]!;
  const c2 = ny * (m[7]! * groundY + m[15]!) - (m[5]! * groundY + m[13]!);
  const det = a1 * b2 - a2 * b1;
  if (Math.abs(det) < 1e-9) return null;
  const spot = { x: (c1 * b2 - c2 * b1) / det, z: (a1 * c2 - a2 * c1) / det };
  // A point above the horizon has its solution behind the camera.
  const depth = clipOf(view, { ...spot, y: groundY }, 1).w;
  if (!(depth >= MIN_DEPTH_M)) return null;
  return groundDistanceM(view, spot) <= maxM ? spot : null;
}

/**
 * Where `p` goes on its plane when it is pushed by `by` px and is not seen,
 * so that nothing under the finger could follow it: up is away from the
 * viewer, by as much as a pixel covers at its distance. On a plane above the
 * eye up is nearer, for there what is nearer is drawn higher. Sideways it goes with
 * the finger where it lies ahead. Null where the phone is held on its side.
 */
export function pushedOver(
  view: ArView,
  p: WorldPoint,
  by: ScreenPoint,
): GroundSpot | null {
  const m = view.viewProjection;
  const level = Math.hypot(m[0]!, m[8]!);
  if (level < 0.3 * Math.hypot(m[0]!, m[4]!, m[8]!)) return null;
  const right = { x: m[0]! / level, z: m[8]! / level };
  const { eye } = view;
  const farM = Math.hypot(p.x - eye.x, p.y - eye.y, p.z - eye.z);
  const perPx = farM * metresPerPxAtOneM(view);
  const aside = by.x * (metresPerPxAt(view, p) ?? perPx);
  const away = (p.y > eye.y ? by.y : -by.y) * perPx;
  return {
    x: p.x + right.x * aside + right.z * away,
    z: p.z + right.z * aside - right.x * away,
  };
}

/** The direction (one metre long) from the eye to all that is drawn at
 *  `at`. */
export function wayThrough(view: ArView, at: ScreenPoint): WorldPoint {
  const m = view.viewProjection;
  const nx = (2 * at.x) / view.widthPx - 1;
  const ny = 1 - (2 * at.y) / view.heightPx;
  // clip.x = nx * clip.w and clip.y = ny * clip.w for a direction: it stands
  // upright on both of these.
  const a = [0, 4, 8].map((i) => m[i]! - nx * m[i + 3]!);
  const b = [0, 4, 8].map((i) => m[i + 1]! - ny * m[i + 3]!);
  const way = {
    x: a[1]! * b[2]! - a[2]! * b[1]!,
    y: a[2]! * b[0]! - a[0]! * b[2]!,
    z: a[0]! * b[1]! - a[1]! * b[0]!,
  };
  // Of the two ways along that line, the one ahead of the camera.
  const length = Math.hypot(way.x, way.y, way.z);
  const k = (clipOf(view, way, 0).w < 0 ? -1 : 1) / length;
  return { x: way.x * k, y: way.y * k, z: way.z * k };
}

/** The direction in which "up" runs on the screen at `p` (unit, CSS px, y
 *  down); null where the phone looks straight along it. */
export function upOnScreen(view: ArView, p: WorldPoint): ScreenPoint | null {
  const c = clipOf(view, p, 1);
  if (c.w < MIN_DEPTH_M) return null;
  const u = clipOf(view, { x: 0, y: 1, z: 0 }, 0);
  // The derivative of the drawn point as it rises.
  const dx = ((u.x * c.w - c.x * u.w) * view.widthPx) / (2 * c.w * c.w);
  const dy = (-(u.y * c.w - c.y * u.w) * view.heightPx) / (2 * c.w * c.w);
  const length = Math.hypot(dx, dy);
  return length < 1e-6 ? null : { x: dx / length, y: dy / length };
}

/**
 * How far to raise `p` (m, negative: lower) so that it is drawn as far along
 * the screen's "up" as `at` is; what `at` lies to the side does not count.
 * Null where no lift does that: the phone looks straight along the vertical,
 * `at` is the spot where all verticals meet, or the point would come within
 * 10 cm of the camera's plane.
 */
export function liftToReach(
  view: ArView,
  p: WorldPoint,
  at: ScreenPoint,
): number | null {
  const axis = upOnScreen(view, p);
  if (axis === null) return null;
  const c = clipOf(view, p, 1);
  const u = clipOf(view, { x: 0, y: 1, z: 0 }, 0);
  // Along the axis, a clip point (x, y, w) is drawn at (ax x + ay y) / w.
  const ax = (axis.x * view.widthPx) / 2;
  const ay = (-axis.y * view.heightPx) / 2;
  const along =
    axis.x * (at.x - view.widthPx / 2) + axis.y * (at.y - view.heightPx / 2);
  const den = ax * u.x + ay * u.y - along * u.w;
  if (Math.abs(den) < 1e-6) return null;
  const lift = (along * c.w - ax * c.x - ay * c.y) / den;
  return c.w + lift * u.w < MIN_DEPTH_M ? null : lift;
}
