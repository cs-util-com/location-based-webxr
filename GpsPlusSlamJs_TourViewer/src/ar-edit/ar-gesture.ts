/**
 * The gestures on a selected item in AR, as a pure state machine: fingers go
 * down, move and lift; out come the pose to show meanwhile and at most ONE
 * edit per gesture. It draws nothing and reads no DOM.
 *
 * @see ar-gesture.ts.md
 */
import {
  angleDiffDeg,
  compassDeg,
  draggedSizeM,
  norm360,
  turnedHeadingDeg,
  type DotBounds,
  type GroundSpot,
  type ScreenPoint,
  type WorldPoint,
} from "../editor3d/gizmo-maths.js";
import {
  groundUnder,
  liftToReach,
  metresPerPxAtOneM,
  projectToScreen,
  pushedOver,
  upOnScreen,
  type ArView,
} from "./ar-view.js";
import {
  gearedTurnDeg,
  meaningOf,
  middleOf,
  movedPair,
  spanPx,
  type FingerPair,
  type LockThresholds,
  type TwistGear,
} from "./two-finger-lock.js";

/** What two fingers moved in parallel do. */
type ParallelShift = "height" | "move" | "none";

export interface GestureParams {
  readonly lock: LockThresholds;
  /** A second finger this soon after the first was meant from the start. */
  readonly graceMs: number;
  /** A finger that stays within this way is still. */
  readonly stillPx: number;
  /** A still finger that lifts within this time taps. */
  readonly tapMs: number;
  /** An item is not moved farther from the viewer than this. */
  readonly maxDistanceM: number;
  /** An item is lifted between these two, metres over `groundY`. */
  readonly minLiftM: number;
  readonly maxLiftM: number;
  /** Going down or up, an item rests on the ground for this way of the
   *  finger, so that none is pushed into the ground without being meant. */
  readonly catchPx: number;
  readonly twist: TwistGear;
  readonly pan: ParallelShift;
}

export const DEFAULT_GESTURE_PARAMS: GestureParams = Object.freeze({
  lock: Object.freeze({ pinchShare: 0.08, twistDeg: 10, shiftPx: 24 }),
  graceMs: 200,
  stillPx: 12,
  tapMs: 400,
  maxDistanceM: 30,
  minLiftM: 0,
  maxLiftM: 8,
  catchPx: 64,
  twist: "half",
  pan: "height",
});

/** Where an item stands: its spot on the ground, its height over it, where it
 *  faces (degrees clockwise from north) and its size. */
export interface ArItemPose {
  readonly x: number;
  readonly z: number;
  readonly liftM: number;
  readonly headingDeg: number;
  readonly sizeM: number;
}

export type ArEditKind = "move" | "turn" | "size" | "lift";

export type ArEdit =
  | { readonly kind: "move"; readonly x: number; readonly z: number }
  | { readonly kind: "turn"; readonly headingDeg: number }
  | { readonly kind: "size"; readonly sizeM: number }
  | { readonly kind: "lift"; readonly liftM: number };

/** What a finger came down on: a part of the selected item's controls, with
 *  the ground spot it stands on (the height handle's is the item's), or the
 *  scene, with the item seen there. The ring's middle is no part: a finger on
 *  it is a finger on the item. */
export type TouchTarget =
  | { readonly part: "turn" | "size" | "lift"; readonly grip: GroundSpot }
  | { readonly part: null; readonly itemId: string | null };

export interface Touch extends ScreenPoint {
  readonly id: number;
}

export type GestureEvent =
  | {
      readonly kind: "down";
      readonly touch: Touch;
      readonly timeMs: number;
      readonly on: TouchTarget;
    }
  /** Every finger that moved in the frame, in ONE event: told one after the
   *  other, two fingers moving in parallel would look like a pinch. */
  | { readonly kind: "move"; readonly touches: readonly Touch[] }
  | { readonly kind: "up"; readonly id: number; readonly timeMs: number }
  /** The browser took this finger away. */
  | { readonly kind: "cancel"; readonly id: number }
  /** AR ended, or the item was let go. */
  | { readonly kind: "reset" };

/** What the gestures work on, as it is at the event. */
export interface GestureScene {
  readonly view: ArView;
  readonly groundY: number;
  readonly selected: {
    readonly pose: ArItemPose;
    readonly sizeBounds: DotBounds;
    /** How low this item goes, for one that can be pushed into the ground: it
     *  is caught there first (`GestureParams.catchPx`). One that is lower
     *  already stays there. Absent: `GestureParams.minLiftM`. */
    readonly minLiftM?: number;
  } | null;
  /** An item whose spot is not on the screen (behind the viewer, or right in
   *  front), or is seen so flat over its plane that a pixel is metres there,
   *  is pushed over that plane: up is away from the viewer. Without this it
   *  hardly moves, not at all, or out of sight. */
  readonly pushesUnseen?: boolean;
}

/** The value a finger is changing, seen from where the gesture started. */
interface Drag {
  readonly kind: ArEditKind;
  /** Start and pose now. */
  readonly from: ArItemPose;
  readonly pose: ArItemPose;
  /** The spot that follows the finger (a move: the item's own). */
  readonly grip: GroundSpot;
  readonly startGrip: GroundSpot;
  /** How far the finger is ahead of what is drawn (px): not zero while the
   *  item waits at a limit, so that it comes back only when the finger does. */
  readonly ahead: ScreenPoint;
  /** The finger is where the item cannot go: it waits. */
  readonly isOut: boolean;
  /** The way of the finger that the ground has caught (px): 0 over it,
   *  `catchPx` under it, between them the item rests on it. */
  readonly caughtPx: number;
}

interface One {
  readonly phase: "one";
  readonly finger: Touch;
  readonly downAt: ScreenPoint;
  readonly downMs: number;
  readonly on: TouchTarget;
  /** The finger went farther than `stillPx`. */
  readonly moved: boolean;
  readonly drag: Drag | null;
}

interface Two {
  readonly phase: "two";
  readonly ids: readonly [number, number];
  readonly start: FingerPair;
  readonly pair: FingerPair;
  readonly from: ArItemPose;
  readonly pose: ArItemPose;
  readonly kind: ArEditKind | null;
  /** The pair at the moment its meaning was settled. */
  readonly lockedAt: FingerPair | null;
  /** The common shift's drag, once that is the meaning. */
  readonly drag: Drag | null;
}

/** `ids`: every finger on the screen, those that do nothing too. `spent`:
 *  nothing more happens until all have lifted. */
export interface GestureState {
  readonly ids: readonly number[];
  readonly now:
    One | Two | { readonly phase: "idle" } | { readonly phase: "spent" };
}

export interface GestureStep {
  readonly state: GestureState;
  /** The pose to show while a gesture holds the item; null: the stored one. */
  readonly pose: ArItemPose | null;
  /** The value that is changing. */
  readonly changing: ArEditKind | null;
  readonly edit: ArEdit | null;
  /** A tap, and the item it is on (null: empty ground). */
  readonly tap: { readonly itemId: string | null } | null;
  /** The finger that moves it is, or was, over the horizon or too far
   *  away. */
  readonly isOut: boolean;
}

const NO_GESTURE: GestureState = Object.freeze({
  ids: Object.freeze([]),
  now: Object.freeze({ phase: "idle" as const }),
});

const wayPx = (a: ScreenPoint, b: ScreenPoint): number =>
  Math.hypot(a.x - b.x, a.y - b.y);
const minus = (a: ScreenPoint, b: ScreenPoint): ScreenPoint => ({
  x: a.x - b.x,
  y: a.y - b.y,
});
const plus = (a: ScreenPoint, b: ScreenPoint): ScreenPoint => ({
  x: a.x + b.x,
  y: a.y + b.y,
});

// ------------------------------------------------------------- the edit

/** Changes smaller than these are none: rounding, not a wish. */
const LEAST_M = 1e-4;
const LEAST_DEG = 1e-2;

function editOf(
  kind: ArEditKind | null,
  from: ArItemPose,
  to: ArItemPose,
): ArEdit | null {
  switch (kind) {
    case "move":
      return Math.hypot(to.x - from.x, to.z - from.z) < LEAST_M
        ? null
        : { kind, x: to.x, z: to.z };
    case "turn":
      return Math.abs(angleDiffDeg(from.headingDeg, to.headingDeg)) < LEAST_DEG
        ? null
        : { kind, headingDeg: to.headingDeg };
    case "size":
      return Math.abs(to.sizeM - from.sizeM) < LEAST_M
        ? null
        : { kind, sizeM: to.sizeM };
    case "lift":
      return Math.abs(to.liftM - from.liftM) < LEAST_M
        ? null
        : { kind, liftM: to.liftM };
    case null:
      return null;
  }
}

/** `pose` with an edit applied: what the store makes of it, too. */
export function editedPose(pose: ArItemPose, edit: ArEdit): ArItemPose {
  const { kind: _, ...values } = edit;
  return { ...pose, ...values };
}

/** Whether `edit` changes `pose` by more than rounding. */
export function changesPose(pose: ArItemPose, edit: ArEdit): boolean {
  return editOf(edit.kind, pose, editedPose(pose, edit)) !== null;
}

// ----------------------------------------------- what follows the finger

const beginDrag = (
  kind: ArEditKind,
  from: ArItemPose,
  grip: GroundSpot,
  { catchPx }: GestureParams,
): Drag => ({
  kind,
  from,
  pose: from,
  grip,
  startGrip: grip,
  ahead: { x: 0, y: 0 },
  isOut: false,
  caughtPx: from.liftM < 0 ? catchPx : 0,
});

/** The point of the line through `a` and `b` nearest to `p`, never past `a`
 *  on the side away from `b`. */
function ontoRay(a: ScreenPoint, b: ScreenPoint, p: ScreenPoint): ScreenPoint {
  const d = minus(b, a);
  const l2 = d.x * d.x + d.y * d.y;
  if (l2 < 1) return p;
  const t = Math.max(0.01, ((p.x - a.x) * d.x + (p.y - a.y) * d.y) / l2);
  return { x: a.x + d.x * t, y: a.y + d.y * t };
}

const spotDistance = (a: GroundSpot, b: GroundSpot): number =>
  Math.hypot(a.x - b.x, a.z - b.z);

type Held = Pick<Drag, "grip" | "pose"> & {
  readonly caughtPx?: number;
  /** What the finger aims at, less the way the ground has caught. */
  readonly reached?: ScreenPoint;
};

/** Puts the moved item on the ground that is seen at `aim`; null: none is. */
function landedAt(
  { pose }: Drag,
  aim: ScreenPoint,
  { view, groundY }: GestureScene,
  { maxDistanceM }: GestureParams,
): Held | null {
  const spot = groundUnder(view, aim, groundY, maxDistanceM);
  return spot && { grip: spot, pose: { ...pose, ...spot } };
}

/** Moves the grip of a knob or a dot to the ground under `aim`; null: no such
 *  ground. */
function gripAt(
  drag: Drag,
  aim: ScreenPoint,
  scene: GestureScene,
  params: GestureParams,
): Held | null {
  const { from, pose, startGrip } = drag;
  const { view, groundY } = scene;
  const spotAt = (p: ScreenPoint) =>
    groundUnder(view, p, groundY, params.maxDistanceM);
  const centre = { x: from.x, z: from.z };
  if (drag.kind === "size") {
    // A dot runs along its spoke: across it the ring is so flat on the
    // screen that a pixel would mean half a metre.
    const c = projectToScreen(view, { ...centre, y: groundY });
    const g = projectToScreen(view, { ...startGrip, y: groundY });
    if (c === null || g === null || scene.selected === null) return null;
    const grip = spotAt(ontoRay(c, g, aim));
    if (grip === null) return null;
    const sizeM = draggedSizeM(
      from.sizeM,
      spotDistance(centre, startGrip),
      spotDistance(centre, grip),
      scene.selected.sizeBounds,
    );
    return { grip, pose: { ...pose, sizeM } };
  }
  const grip = spotAt(aim);
  if (grip === null) return null;
  const headingDeg = turnedHeadingDeg(
    from.headingDeg,
    compassDeg(centre, startGrip),
    compassDeg(centre, grip),
    false,
  );
  return { grip, pose: { ...pose, headingDeg } };
}

/**
 * The drag after its finger moved by `by` px: what it holds is drawn that far
 * from where it was drawn, in the view as it is NOW. So a finger that rests
 * while the phone moves changes nothing.
 */
function dragged(
  drag: Drag,
  by: ScreenPoint,
  scene: GestureScene,
  params: GestureParams,
): Drag {
  const { view, groundY } = scene;
  // A push that led too far is over; the finger that rests is still out there.
  if (scene.pushesUnseen && drag.isOut && by.x === 0 && by.y === 0) return drag;
  const drawnAt = (d: Held) =>
    projectToScreen(view, {
      ...d.grip,
      y: drag.kind === "lift" ? groundY + d.pose.liftM : groundY,
    });
  const drawn = drawnAt(drag);
  if (scene.pushesUnseen && !isSeen(drag, drawn, scene)) {
    return pushed(drag, by, scene, params);
  }
  // Behind the viewer: nothing on the screen could follow the finger.
  if (drawn === null) return drag;
  const aim = plus(plus(drawn, drag.ahead), by);
  const follow = { lift: liftedTo, move: landedAt, turn: gripAt, size: gripAt };
  const next = follow[drag.kind](drag, aim, scene, params);
  // A quick finger may leave the part of the plane that is seen well at once.
  if (
    scene.pushesUnseen &&
    drag.kind === "move" &&
    (next === null || isFlat(next.grip, scene))
  ) {
    return pushed(drag, by, scene, params);
  }
  const kept: Drag = { ...drag, ...next, isOut: next === null };
  const reached = next?.reached ?? aim;
  const ahead = minus(reached, drawnAt(kept) ?? reached);
  if (drag.kind !== "lift") return { ...kept, ahead };
  // Only the way along the screen's "up" counts for a lift. Kept, the way to
  // the side would turn into height once the phone rolls.
  const up = upOnScreen(view, {
    ...kept.grip,
    y: groundY + kept.pose.liftM,
  });
  return { ...kept, ahead: up === null ? ahead : along(up, ahead) };
}

/** Seen from less far over or under its plane than this a spot is seen flat,
 *  as a share of its distance: about 12 degrees. A pixel is five times as far there
 *  as on a wall. */
const FLAT = 0.2;

const isFlat = (
  spot: GroundSpot,
  { view: { eye }, groundY }: GestureScene,
): boolean => Math.abs(eye.y - groundY) < FLAT * spotDistance(spot, eye);

/** Whether what a finger drags is drawn where the finger could take it along.
 *  A height is changed on the item itself, which may be seen while its spot
 *  is not. */
function isSeen(
  { kind, grip }: Drag,
  drawn: ScreenPoint | null,
  scene: GestureScene,
): boolean {
  if (drawn === null || kind !== "move") return drawn !== null;
  const { widthPx, heightPx } = scene.view;
  const { x, y } = drawn;
  const isOnScreen = Math.min(x, y, widthPx - x, heightPx - y) >= 0;
  return isOnScreen && !isFlat(grip, scene);
}

/** The drag of an item that is not seen well enough, after its finger moved by `by`
 *  px. */
function pushed(
  drag: Drag,
  by: ScreenPoint,
  scene: GestureScene,
  params: GestureParams,
): Drag {
  const { view, groundY } = scene;
  const { maxDistanceM } = params;
  const { pose, kind } = drag;
  const at = { x: pose.x, y: groundY + pose.liftM, z: pose.z };
  const still = { ...drag, ahead: { x: 0, y: 0 } };
  if (kind === "lift") {
    const { x, y, z } = view.eye;
    const farM = Math.hypot(at.x - x, at.y - y, at.z - z);
    const perPx = farM * metresPerPxAtOneM(view);
    const catchPx = catchOf(scene, params);
    const { overPx, caughtPx } = pastCatch(
      pose.liftM / perPx - (catchPx && drag.caughtPx) - by.y,
      catchPx,
    );
    const liftM = withinLift(overPx * perPx, drag, scene, params);
    return { ...still, caughtPx, pose: { ...pose, liftM } };
  }
  if (kind !== "move") return drag;
  const spot = pushedOver(view, { ...at, y: groundY }, by);
  const isOut =
    spot === null ||
    spotDistance(spot, view.eye) >
      Math.max(maxDistanceM, spotDistance(pose, view.eye));
  if (isOut) return { ...still, isOut };
  return { ...still, isOut, grip: spot, pose: { ...pose, ...spot } };
}

/** The part of `v` along the unit vector `axis`. */
function along(axis: ScreenPoint, v: ScreenPoint): ScreenPoint {
  const length = axis.x * v.x + axis.y * v.y;
  return { x: axis.x * length, y: axis.y * length };
}

/** How low the item of `drag` goes. */
function lowest(
  { from }: Drag,
  { selected }: GestureScene,
  { minLiftM }: GestureParams,
): number {
  const own = selected?.minLiftM;
  return own === undefined ? minLiftM : Math.min(own, from.liftM);
}

const withinLift = (
  liftM: number,
  drag: Drag,
  scene: GestureScene,
  params: GestureParams,
): number =>
  Math.min(params.maxLiftM, Math.max(lowest(drag, scene, params), liftM));

/** The way the ground catches: none for an item that stops at it, and none
 *  where items stand anywhere (`GestureParams.minLiftM` below 0). */
const catchOf = (
  { selected }: GestureScene,
  { catchPx }: GestureParams,
): number => ((selected?.minLiftM ?? 0) < 0 ? catchPx : 0);

/** Where a finger `fingerPx` over the ground has the item: that far over it, on
 *  it for the first `catchPx` below, and from there on in it. */
function pastCatch(
  fingerPx: number,
  catchPx: number,
): { readonly overPx: number; readonly caughtPx: number } {
  if (fingerPx >= 0) return { overPx: fingerPx, caughtPx: 0 };
  if (fingerPx > -catchPx) return { overPx: 0, caughtPx: -fingerPx };
  return { overPx: fingerPx + catchPx, caughtPx: catchPx };
}

/** Lifts the drag's item to where `aim` is drawn, or by what the ground
 *  leaves of that way. */
function liftedTo(
  drag: Drag,
  aim: ScreenPoint,
  scene: GestureScene,
  params: GestureParams,
): Held | null {
  const { view, groundY } = scene;
  const { grip, pose } = drag;
  const point: WorldPoint = { ...grip, y: groundY + pose.liftM };
  const by = liftToReach(view, point, aim);
  if (by === null) return null;
  const held = (liftM: number) => ({
    grip,
    pose: { ...pose, liftM: withinLift(liftM, drag, scene, params) },
  });
  const catchPx = catchOf(scene, params);
  const ground: WorldPoint = { ...grip, y: groundY };
  const zero = projectToScreen(view, ground);
  const up = upOnScreen(view, ground);
  if (catchPx === 0 || zero === null || up === null) {
    return held(pose.liftM + by);
  }
  const { x, y } = minus(aim, zero);
  const { overPx, caughtPx } = pastCatch(
    x * up.x + y * up.y - drag.caughtPx,
    catchPx,
  );
  // On the side where it was: the finger's own way counts in full.
  if (overPx !== 0 && caughtPx === drag.caughtPx) {
    return { ...held(pose.liftM + by), caughtPx };
  }
  const reached = plus(zero, { x: up.x * overPx, y: up.y * overPx });
  const liftM = overPx === 0 ? 0 : liftToReach(view, ground, reached);
  return liftM === null ? null : { ...held(liftM), caughtPx, reached };
}

// ------------------------------------------------------------- the machine

const step = (
  state: GestureState,
  rest: Partial<Omit<GestureStep, "state">> = {},
): GestureStep => ({
  state,
  pose: null,
  changing: null,
  edit: null,
  tap: null,
  isOut: false,
  ...rest,
});

/** Before the first finger. */
export const NO_STEP: GestureStep = Object.freeze(step(NO_GESTURE));

/** Whether the finger of a move is where the item cannot go. */
const isOutOf = (drag: Drag | null): boolean =>
  drag?.kind === "move" && drag.isOut;

/** Nothing more until all fingers are up. */
const spent = (ids: readonly number[]): GestureState =>
  ids.length === 0 ? NO_GESTURE : { ids, now: { phase: "spent" } };

/** The step that only shows what a finger holds. */
function showing(state: GestureState): GestureStep {
  const { now } = state;
  if (now.phase === "one" && now.drag !== null) {
    const { pose, kind: changing } = now.drag;
    return step(state, { pose, changing, isOut: isOutOf(now.drag) });
  }
  if (now.phase === "two") {
    const { pose, kind: changing } = now;
    return step(state, { pose, changing, isOut: isOutOf(now.drag) });
  }
  return step(state);
}

function onDown(
  state: GestureState,
  event: Extract<GestureEvent, { kind: "down" }>,
  scene: GestureScene,
  params: GestureParams,
): GestureStep {
  const { touch } = event;
  if (state.ids.includes(touch.id)) return showing(state);
  const ids = [...state.ids, touch.id];
  const { now } = state;
  if (now.phase === "idle") {
    return step({
      ids,
      now: {
        phase: "one",
        finger: touch,
        downAt: touch,
        downMs: event.timeMs,
        on: event.on,
        moved: false,
        drag: null,
      },
    });
  }
  // A third finger: not what two fingers were doing, so nothing was meant.
  if (now.phase !== "one") return step(spent(ids));
  if (scene.selected === null) return step(spent(ids));
  return secondFinger(ids, now, event, scene, params);
}

function secondFinger(
  ids: readonly number[],
  now: One,
  { touch, timeMs, on }: Extract<GestureEvent, { kind: "down" }>,
  scene: GestureScene,
  params: GestureParams,
): GestureStep {
  const together = timeMs - now.downMs <= params.graceMs;
  // Two fingers put down together were one wish, also where one of them
  // happened to meet a part. Else a part keeps to the finger that holds it,
  // and one that comes later holds nothing.
  const joins =
    now.on.part === null
      ? on.part === null || together
      : together && !now.moved;
  if (!joins) return showing({ ids, now });
  const { drag } = now;
  const edit =
    together || drag === null ? null : editOf(drag.kind, drag.from, drag.pose);
  const stored = drag?.from ?? scene.selected!.pose;
  const from = edit === null ? stored : editedPose(stored, edit);
  const pair: FingerPair = { a: now.finger, b: touch, twistDeg: 0 };
  return step(
    {
      ids,
      now: {
        phase: "two",
        ids: [now.finger.id, touch.id],
        start: pair,
        pair,
        from,
        pose: from,
        kind: null,
        lockedAt: null,
        drag: null,
      },
    },
    { pose: from, edit, isOut: isOutOf(drag) },
  );
}

function moveOne(
  now: One,
  touches: readonly Touch[],
  scene: GestureScene,
  params: GestureParams,
): One {
  const finger = touches.find((t) => t.id === now.finger.id);
  if (finger === undefined) return now;
  if (!now.moved) {
    if (wayPx(finger, now.downAt) <= params.stillPx) return { ...now, finger };
    // The value starts at zero here: the way so far only told a drag from
    // a tap.
    const pose = scene.selected?.pose;
    const drag =
      pose === undefined
        ? null
        : now.on.part === null
          ? beginDrag("move", pose, { x: pose.x, z: pose.z }, params)
          : beginDrag(now.on.part, pose, now.on.grip, params);
    return { ...now, finger, moved: true, drag };
  }
  if (now.drag === null) return { ...now, finger };
  const by = minus(finger, now.finger);
  return { ...now, finger, drag: dragged(now.drag, by, scene, params) };
}

function lockTwo(now: Two, params: GestureParams): Two {
  const meaning = meaningOf(now.start, now.pair, params.lock);
  if (meaning === null) return now;
  const lockedAt = now.pair;
  if (meaning === "pinch") return { ...now, lockedAt, kind: "size" };
  if (meaning === "twist") return { ...now, lockedAt, kind: "turn" };
  // With `none` the shift is settled all the same: it must not end as a
  // turn or a size because the fingers drifted.
  if (params.pan === "none") return { ...now, lockedAt };
  const kind = params.pan === "height" ? "lift" : "move";
  const spot = { x: now.from.x, z: now.from.z };
  const drag = beginDrag(kind, now.from, spot, params);
  return { ...now, lockedAt, kind, drag };
}

function moveTwo(
  before: Two,
  touches: readonly Touch[],
  scene: GestureScene,
  params: GestureParams,
): Two {
  const at = (id: number, old: ScreenPoint): ScreenPoint =>
    touches.find((t) => t.id === id) ?? old;
  const pair = movedPair(
    before.pair,
    at(before.ids[0], before.pair.a),
    at(before.ids[1], before.pair.b),
  );
  const now: Two = { ...before, pair };
  const { from, lockedAt } = now;
  if (lockedAt === null) return lockTwo(now, params);
  if (now.drag !== null) {
    const by = minus(middleOf(pair), middleOf(before.pair));
    const drag = dragged(now.drag, by, scene, params);
    return { ...now, drag, pose: drag.pose };
  }
  if (now.kind === "size") {
    const { min, max } = scene.selected!.sizeBounds;
    const sizeM = (from.sizeM * spanPx(pair)) / spanPx(lockedAt);
    return {
      ...now,
      pose: { ...from, sizeM: Math.min(max, Math.max(min, sizeM)) },
    };
  }
  if (now.kind === "turn") {
    const turn = gearedTurnDeg(pair.twistDeg - lockedAt.twistDeg, params.twist);
    return {
      ...now,
      pose: { ...from, headingDeg: norm360(from.headingDeg + turn) },
    };
  }
  return now;
}

/** The only finger that did anything lifts: its drag is written, or it was
 *  a tap. */
function liftOne(
  now: One,
  ids: readonly number[],
  timeMs: number,
  params: GestureParams,
): GestureStep {
  const { drag, on } = now;
  if (drag !== null) {
    const edit = editOf(drag.kind, drag.from, drag.pose);
    return step(spent(ids), { edit, isOut: isOutOf(drag) });
  }
  const taps =
    !now.moved && ids.length === 0 && timeMs - now.downMs <= params.tapMs;
  if (!taps || on.part !== null) return step(spent(ids));
  return step(spent(ids), { tap: { itemId: on.itemId } });
}

/** Whether the finger is one of those that change something. */
function holds(now: GestureState["now"], id: number): boolean {
  if (now.phase === "one") return now.finger.id === id;
  return now.phase === "two" && now.ids.includes(id);
}

/** A finger leaves the screen: lifted, or taken away (`timeMs` null). */
function onGone(
  state: GestureState,
  id: number,
  timeMs: number | null,
  params: GestureParams,
): GestureStep {
  if (!state.ids.includes(id)) return showing(state);
  const ids = state.ids.filter((other) => other !== id);
  const { now } = state;
  if (now.phase === "idle" || now.phase === "spent") return step(spent(ids));
  // One without effect may leave and end nothing.
  if (!holds(now, id)) return showing({ ids, now });
  if (timeMs === null) return step(spent(ids));
  if (now.phase === "one") return liftOne(now, ids, timeMs, params);
  const edit = editOf(now.kind, now.from, now.pose);
  return step(spent(ids), { edit, isOut: isOutOf(now.drag) });
}

function onMove(
  state: GestureState,
  touches: readonly Touch[],
  scene: GestureScene,
  params: GestureParams,
): GestureStep {
  const { now } = state;
  if (now.phase === "one") {
    return showing({ ...state, now: moveOne(now, touches, scene, params) });
  }
  if (now.phase === "two" && scene.selected !== null) {
    return showing({ ...state, now: moveTwo(now, touches, scene, params) });
  }
  return showing(state);
}

/** The gesture after `event`. Pure: the caller keeps the state, shows the
 *  pose, and stores the edit before it sends the next event. */
export function gestureStep(
  state: GestureState,
  event: GestureEvent,
  scene: GestureScene,
  params: GestureParams = DEFAULT_GESTURE_PARAMS,
): GestureStep {
  switch (event.kind) {
    case "down":
      return onDown(state, event, scene, params);
    case "move":
      return onMove(state, event.touches, scene, params);
    case "up":
      return onGone(state, event.id, event.timeMs, params);
    case "cancel":
      return onGone(state, event.id, null, params);
    case "reset":
      // A finger still on the screen is unknown from here on: when AR ends,
      // the browser never says that it lifted.
      return step(NO_GESTURE);
  }
}
