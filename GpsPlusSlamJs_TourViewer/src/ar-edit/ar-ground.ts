/**
 * The level ground an AR gesture works on: the scanned mesh's height under
 * the item, else the ground it had, else the item's own foot, or lower where
 * that is too near the eye's height to drag on. Never over the foot. Asked
 * before a gesture begins and kept to its end. Pure: the mesh comes in as a
 * question.
 *
 * @see ar-ground.ts.md
 */
import type { SurfaceAt } from "../ar-gesture-host.js";
import type { WorldPoint } from "../editor3d/gizmo-maths.js";
import { projectToScreen, type ArView } from "./ar-view.js";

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
  /** Where nothing shows the ground, a plane less than this under the eye is
   *  seen too much from its edge to drag an item on (m). */
  leastUnderEyeM: 0.9,
});

type GroundParams = Readonly<Record<keyof typeof AR_GROUND, number>>;

/** A height on the item's vertical, against what the mesh shows there. */
interface Probe {
  readonly hit: ReturnType<SurfaceAt>;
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
 * search goes down until that changes, then closes in. Each `next` asks the
 * mesh at most once.
 */
function* meshBelow(input: {
  readonly view: () => ArView;
  readonly foot: WorldPoint;
  readonly surfaceAt: SurfaceAt;
  readonly maxLiftM: number;
  readonly params: GroundParams;
}): Generator<undefined, number | null> {
  const { foot, params } = input;
  const least = foot.y - input.maxLiftM;
  let over = Number.POSITIVE_INFINITY;
  let under = Number.NEGATIVE_INFINITY;
  let step = params.firstStepM;
  let closing = 0;
  let y = foot.y;
  let found: number | null = null;
  for (let i = 0; i < params.mostPicks; i++) {
    if (i > 0) yield;
    const at = { ...foot, y };
    const { hit, is } = probeAt(input.view(), at, input.surfaceAt, params);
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

/** The ground under an item. */
export interface Ground {
  readonly y: number;
  /** No mesh showed it, now or before: it is the item's own lower edge or a
   *  plane well under the eye. */
  readonly guessed: boolean;
  /** The mesh's own height, which `y` is under where the item reaches below
   *  it. Absent: none was seen, or it is `y`. */
  readonly meshY?: number | undefined;
}

/** What the ground is looked for with. */
interface GroundQuestion {
  /** Null without a mesh. */
  readonly surfaceAt: SurfaceAt | null;
  readonly last: Ground | null;
  readonly maxLiftM: number;
  /** How high over its foot the item's lower edge is (`GroundAtHand`);
   *  absent: at it. */
  readonly edgeM?: number;
  readonly params?: GroundParams;
}

/** What `search` finds when it is asked to its end at once. */
function atOnce<T>(search: Generator<undefined, T>): T {
  for (;;) {
    const { done, value } = search.next();
    if (done === true) return value;
  }
}

/**
 * The height of the ground for an item that stands at `foot`: the mesh's
 * under it; without one there `last`, the ground this item had before; else
 * its lower edge, or a plane `leastUnderEyeM` under the eye where that edge
 * is higher. The edge itself where the ground found so is over it, or farther
 * below it than `maxLiftM`.
 */
export function groundBelow(
  input: GroundQuestion & { readonly view: ArView; readonly foot: WorldPoint },
): Ground {
  return atOnce(
    searchGround({
      ...input,
      view: () => input.view,
      foot: () => input.foot,
    }),
  );
}

/**
 * The same, one question to the mesh per `next`, for a search spread over
 * several frames. The phone may move between them: each question is asked from
 * where it is then, and the answer is held against where the item stands at
 * the end.
 */
export function* searchGround(
  input: GroundQuestion & {
    readonly view: () => ArView;
    readonly foot: () => WorldPoint;
  },
): Generator<undefined, Ground> {
  const { view, surfaceAt, last, maxLiftM, params = AR_GROUND } = input;
  const from = input.foot();
  const { edgeM = 0 } = input;
  // `maxLiftM` counts from the lower edge.
  const deep = { maxLiftM: maxLiftM - edgeM };
  const mesh =
    surfaceAt === null
      ? null
      : yield* meshBelow({ view, foot: from, surfaceAt, ...deep, params });
  const edge = input.foot().y + edgeM;
  const y = mesh ?? last?.y ?? view().eye.y - params.leastUnderEyeM;
  const guessed = mesh === null && (last?.guessed ?? true);
  // Out of reach: the item is in the air, whatever was seen far below.
  if (edge - y > maxLiftM) return { y: edge, guessed: true };
  const meshY = mesh ?? last?.meshY;
  return { y: Math.min(y, edge), guessed, meshY };
}

/** An item that is farther than this over where a new one stands hangs, or was
 *  raised (m); a scanned mesh can lie nearly as far under one that stands. */
const HANGS_FROM_M = 0.3;

/**
 * The height of an item's pose once it is put on level ground at `newY`: as
 * far over that as it hung over its own `ground` or was raised there, or on it
 * as a new item is: on its pose, or on its lower edge where the pose is its
 * `middle`. Where nothing showed its ground, the latter is held against
 * `newY`, and any other stands. `edgeM`: how high over its foot its lower edge
 * is.
 */
export function heightOn(
  newY: number,
  item: { readonly foot: WorldPoint; readonly middle: boolean },
  edgeM: number,
  ground: Ground,
): number {
  const { y } = item.foot;
  const standsM = item.middle ? Math.max(0, -edgeM) : 0;
  const guess = standsM > 0 ? newY : y;
  const overM = y - (ground.guessed ? guess : (ground.meshY ?? ground.y));
  return newY + (overM - standsM > HANGS_FROM_M ? overM : standsM);
}

/** Steps up from a point under the ground until one is over it (m). */
const RISES_M = [0, 0.3, 0.8, 1.6];

/**
 * The ground at `spot`, for an item that stood in it elsewhere at the height
 * `spot.y`: up a slope or a kerb it is over that, down one below. Null where
 * the mesh does not show it.
 */
export function groundAround(input: {
  readonly view: ArView;
  readonly spot: WorldPoint;
  readonly surfaceAt: SurfaceAt;
  readonly maxLiftM: number;
}): number | null {
  const { view, spot, surfaceAt, maxLiftM } = input;
  const params = AR_GROUND;
  for (const riseM of RISES_M) {
    const foot = { ...spot, y: spot.y + riseM };
    if (probeAt(view, foot, surfaceAt, params).is === "under") continue;
    const ask = { view: () => view, foot, surfaceAt, maxLiftM, params };
    const found = atOnce(meshBelow(ask));
    // A point off the screen counts as over the ground, and finds none.
    if (found !== null) return found;
  }
  return null;
}
