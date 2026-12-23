/**
 * The level ground an AR gesture works on: the scanned mesh's height under
 * the item, else the item's own foot. Asked before a gesture begins and kept
 * to its end. Pure: the mesh comes in as a question.
 *
 * @see ar-ground.ts.md
 */
import type { WorldPoint } from "../editor3d/gizmo-maths.js";
import { projectToScreen, type ArView } from "./ar-view.js";

/** What the scanned mesh shows at a screen point, in the coordinates of the
 *  gestures; `up` is how far its surface faces upwards (1: level). */
export interface SurfaceHit extends WorldPoint {
  readonly up: number;
}

/** The mesh under a screen point (x and y from -1 to 1, y up); null with
 *  none there. */
export type SurfaceAt = (ndc: {
  readonly x: number;
  readonly y: number;
}) => SurfaceHit | null;

export const AR_GROUND = Object.freeze({
  /** The mesh passes through a point when it is seen this close to it (m). */
  nearM: 0.15,
  /** The first step down where what is seen gives no better guess (m), and
   *  how much longer each next one is. */
  firstStepM: 0.3,
  stepGrows: 1.35,
  /** A surface that faces up less than this is a wall. */
  leastUp: 0.5,
  /** Questions to the mesh for one ground at most. */
  mostPicks: 16,
});

type GroundParams = Readonly<Record<keyof typeof AR_GROUND, number>>;

/** A height on the item's vertical, against what the mesh shows there. */
interface Probe {
  readonly hit: SurfaceHit | null;
  /** `over`: the mesh is seen behind that point, is a wall there, or is not
   *  seen; `under`: it is seen in front, or the point is below the screen;
   *  `on`: it passes through. */
  readonly is: "over" | "on" | "under";
}

const away = (a: WorldPoint, b: WorldPoint): number =>
  Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

function probeAt(
  view: ArView,
  p: WorldPoint,
  surfaceAt: SurfaceAt,
  params: GroundParams,
): Probe {
  const at = projectToScreen(view, p);
  if (at !== null && at.y > view.heightPx) return { hit: null, is: "under" };
  const hit =
    at === null
      ? null
      : surfaceAt({
          x: (2 * at.x) / view.widthPx - 1,
          y: 1 - (2 * at.y) / view.heightPx,
        });
  if (hit === null) return { hit, is: "over" };
  const beyondM = away(hit, view.eye) - away(p, view.eye);
  if (beyondM < -params.nearM) return { hit, is: "under" };
  const level = hit.up >= params.leastUp;
  return { hit, is: level && beyondM <= params.nearM ? "on" : "over" };
}

/**
 * The height at which the mesh crosses the vertical through `foot`, from
 * there down to `maxLiftM`; null where it is not seen to. The mesh is behind
 * every point over the ground and in front of every point under it, so the
 * search goes down until that changes, then closes in.
 */
function meshBelow(input: {
  readonly view: ArView;
  readonly foot: WorldPoint;
  readonly surfaceAt: SurfaceAt;
  readonly maxLiftM: number;
  readonly params: GroundParams;
}): number | null {
  const { view, foot, params } = input;
  const least = foot.y - input.maxLiftM;
  let over = Number.POSITIVE_INFINITY;
  let under = Number.NEGATIVE_INFINITY;
  let step = params.firstStepM;
  let closing = 0;
  let y = foot.y;
  let found: number | null = null;
  for (let i = 0; i < params.mostPicks; i++) {
    const { hit, is } = probeAt(view, { ...foot, y }, input.surfaceAt, params);
    // A level surface that is seen is the likeliest height to try next.
    const seenY = hit !== null && hit.up >= params.leastUp ? hit.y : null;
    if (is === "on") {
      found = hit!.y;
      if (Math.abs(found - y) < 0.01) return found;
      y = found;
      continue;
    }
    if (found !== null) return found;
    if (is === "over") over = y;
    else under = y;
    // Something stands before the item itself.
    if (over === Number.POSITIVE_INFINITY) return null;
    const between = under > Number.NEGATIVE_INFINITY;
    if (between) closing += 1;
    // On a slope the guesses swing from side to side, so only every second
    // one is taken once the ground is known to be between two heights.
    if (
      closing % 2 === (between ? 1 : 0) &&
      seenY !== null &&
      seenY < over &&
      seenY > Math.max(under, least)
    ) {
      y = seenY;
    } else if (between) {
      y = (over + under) / 2;
    } else {
      y -= step;
      step *= params.stepGrows;
    }
    if (y < least) return null;
  }
  return found;
}

/**
 * The height of the ground for an item that stands at `foot`: the mesh's
 * under it; without one there `last`, the ground this item had before; else
 * its foot. Never over the foot, nor farther below than `maxLiftM`.
 */
export function groundBelow(input: {
  readonly view: ArView;
  readonly foot: WorldPoint;
  /** Null without a mesh. */
  readonly surfaceAt: SurfaceAt | null;
  readonly last: number | null;
  readonly maxLiftM: number;
  readonly params?: GroundParams;
}): number {
  const { foot, surfaceAt, last, maxLiftM, params = AR_GROUND } = input;
  const mesh =
    surfaceAt === null
      ? null
      : meshBelow({ view: input.view, foot, surfaceAt, maxLiftM, params });
  const y = mesh ?? last ?? foot.y;
  return y <= foot.y && foot.y - y <= maxLiftM ? y : foot.y;
}
