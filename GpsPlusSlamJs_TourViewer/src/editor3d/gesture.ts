/**
 * One drag of the gizmo, from the press to the release: what it shows
 * meanwhile (`preview`) and the one edit it writes (`edit`). Pure: the
 * scene hands it the world it needs (the ground under the pointer, the
 * level plane under it) and draws the preview itself; nothing here
 * dispatches, so a drag's frames write nothing to the store.
 *
 * A gesture knows neither what a pose is made of nor what kind of thing
 * it moves: the pose is read and changed through the caller's
 * `PoseSpace` alone (the tour's: `tour-gesture.ts`), and whether the
 * target turns, lifts, bends or has dots, and within which bounds, is the
 * target's.
 *
 * - **move** (the middle): the object follows the SAMPLED ground under
 *   the pointer (`groundUnder`, the globe's `groundHit`), offset by where
 *   it was grabbed, keeping its height above the ground (`startMove`);
 *   Shift snaps to half metres. A pointer over ground not loaded yet (a
 *   `not-loaded` miss, or no pose at the new spot) waits and is tried
 *   again each frame (`retry`) until the ground arrives; any other miss
 *   (the sky, under the ground, out of reach) is dropped, and the last
 *   spot found stays.
 * - **turn** (the knob, on what turns): the heading follows
 *   the pointer's bearing round the centre on the level plane, whole
 *   degrees (15 with Shift).
 * - **dot** (on what has dots): a reach (a station's found radius:
 *   half metres, tenths with Shift), or a size or a factor (scaled by the
 *   dot's distance against where it was grabbed), within the bounds the
 *   target gives.
 *
 * A hold of the keys (`startKeyGesture`) is one gesture too: its presses
 * nudge, turn (what turns) or lift (what lifts) the pose reached so far,
 * and its release writes one edit.
 *
 * @see gesture.ts.md
 */
import {
  bentDeg,
  compassDeg,
  draggedRadiusM,
  draggedScale,
  draggedSizeM,
  groupScaleBounds,
  turnedHeadingDeg,
  type DotBounds,
  type GizmoHandle,
  type GizmoSubject,
  type SceneKey,
  type ScreenPoint,
  type WorldPoint,
} from "./gizmo-maths.js";

/**
 * How an editor's poses are read and changed: everything a gesture needs
 * of a pose, whose own fields only the implementation knows (a latitude
 * and a longitude for the tour, plain metres for another scene). Every
 * method is pure of the pose it is given: a changed pose is a new one.
 */
export interface PoseSpace<Pose> {
  /** Where it faces (degrees clockwise from north). */
  headingOf(pose: Pose): number;
  /** Turned `deg` clockwise (seen from above) where it stands. */
  turned(pose: Pose, deg: number): Pose;
  /** One move of `pose`: the pose at a point of the world's ground, as
   *  high above it as at the start. It remembers the ground under the
   *  start once that is known, so terrain that refines during the drag
   *  does not shift the height. Null while the ground at the start or at
   *  the goal has not loaded. */
  startMove(pose: Pose): (to: WorldPoint) => Pose | null;
  /** Moved by metres, keeping its height above the ground. */
  nudged(pose: Pose, eastM: number, northM: number): Pose;
  /** Raised `m` metres (lowered when negative). */
  lifted(pose: Pose, m: number): Pose;
  /** Whether two poses are the same pose: such a gesture writes nothing. */
  same(a: Pose, b: Pose): boolean;
}

/** Why no ground was found under a pointer (the globe's reasons). */
type GroundMiss = "not-loaded" | "below-start" | "out-of-reach" | "above";

/** The ground under a pointer: a point in the world, or why none. */
export type GroundUnder =
  { readonly at: WorldPoint } | { readonly miss: GroundMiss };

/** What a gesture reads of the scene. */
export interface GestureWorld {
  /** The sampled ground under the pointer. */
  groundUnder(pointer: ScreenPoint): GroundUnder;
  /** Where the pointer's ray meets the level plane at height `y`, or null
   *  (a ray parallel to it, or pointing away). */
  planeUnder(pointer: ScreenPoint, y: number): WorldPoint | null;
}

/** What a gesture edits: an object's pose, handles and dots. `Ref` is how
 *  the caller names the object: handed back in the edit, never read. */
export interface GestureTarget<Pose, Ref> {
  readonly ref: Ref;
  readonly pose: Pose;
  /** Turning it shows: it takes the knob and the turn keys. */
  readonly turns: boolean;
  /** It takes the lift keys. */
  readonly lifts: boolean;
  /** Its dots: what they set, the value and its bounds; null: none. */
  readonly extent: (NonNullable<GizmoSubject["extent"]> & DotBounds) | null;
  /** Its bend and the largest either way (degrees), for what bends;
   *  absent: no bend knob. */
  readonly bend?: { readonly deg: number; readonly maxDeg: number };
  /** Only its dots may be dragged. */
  readonly locked: boolean;
  /** The ground under it in the world: the gizmo's centre. */
  readonly centre: WorldPoint;
  /** A group's (a folder's) members: their bodies are its grips, and a
   *  click on one picks it alone; absent for one object. */
  readonly members?: readonly string[];
  /** Where it points, for a sign or a ground arrow that points: the
   *  point in the world and the world's points in its station's frame
   *  (m; null where none can be said). Absent: no point handle. */
  readonly point?: {
    readonly at: WorldPoint;
    local(at: WorldPoint): readonly [number, number, number] | null;
  };
}

/** What the scene shows while a gesture runs. */
export interface GesturePreview<Pose> {
  readonly pose: Pose;
  /** The dots' value; null for a placeable without dots. */
  readonly value: number | null;
  /** The bend, for what bends; absent otherwise. */
  readonly bendDeg?: number;
  /** Where it points (the world), for what points; absent otherwise. */
  readonly pointAt?: WorldPoint;
}

/** The one edit a gesture writes: the object's whole pose, its dots'
 *  value, its bend, or the point it points to (as `point.local` gives
 *  it, m). */
export type GestureEdit<Pose, Ref> =
  | { readonly kind: "pose"; readonly ref: Ref; readonly pose: Pose }
  | { readonly kind: "extent"; readonly ref: Ref; readonly value: number }
  | { readonly kind: "bend"; readonly ref: Ref; readonly deg: number }
  | {
      readonly kind: "point";
      readonly ref: Ref;
      readonly at: readonly [number, number, number];
    };

export interface Gesture<Pose, Ref> {
  readonly handle: GizmoHandle;
  readonly target: GestureTarget<Pose, Ref>;
  /** The pointer moved; `fine` is Shift (snap, or finer steps). */
  move(pointer: ScreenPoint, fine: boolean): void;
  /** Each frame: a pointer that waits for its ground, tried again. */
  retry(): void;
  /** A pointer waits for the ground under it to load. */
  waiting(): boolean;
  preview(): GesturePreview<Pose>;
  /** The edit to write on release, or null when nothing changed. */
  edit(): GestureEdit<Pose, Ref> | null;
}

/** The least distance a size's dot counts from its centre (m). */
const MIN_DOT_M = 0.2;

/** What the gizmo is drawn for: `target` as `now` shows it, at
 *  `centre`; a group's with its members' reach `spanM` (the scene
 *  measures it from their drawings). */
export function gizmoSubjectOf<Pose, Ref>(
  target: GestureTarget<Pose, Ref>,
  now: GesturePreview<Pose>,
  centre: WorldPoint,
  space: Pick<PoseSpace<Pose>, "headingOf">,
  spanM?: number,
): GizmoSubject {
  const { extent } = target;
  return {
    ...(target.members === undefined ? {} : { spanM: spanM ?? 0 }),
    centre,
    headingDeg: space.headingOf(now.pose),
    turns: target.turns,
    extent:
      extent === null || now.value === null
        ? null
        : extent.kind === "scale"
          ? { kind: "scale", value: now.value, ring: extent.ring }
          : { kind: extent.kind, value: now.value },
    ...(target.bend === undefined
      ? {}
      : { bendDeg: now.bendDeg ?? target.bend.deg }),
    ...(target.point === undefined
      ? {}
      : { pointAt: now.pointAt ?? target.point.at }),
    locked: target.locked,
  };
}

/** Whether `target`'s pose is locked (only its dots may be dragged). */
export function poseLocked(
  target: Pick<GestureTarget<unknown, unknown>, "locked">,
): boolean {
  return target.locked;
}

/** What `target` shows before any gesture moved it. */
function restingPreview<Pose, Ref>(
  target: GestureTarget<Pose, Ref>,
): GesturePreview<Pose> {
  return {
    pose: target.pose,
    value: target.extent?.value ?? null,
    ...(target.bend === undefined ? {} : { bendDeg: target.bend.deg }),
    ...(target.point === undefined ? {} : { pointAt: target.point.at }),
  };
}

/** The ground under the pointer, else the level plane at `y`. */
function grabPoint(
  world: GestureWorld,
  pointer: ScreenPoint,
  y: number,
): WorldPoint | null {
  const under = world.groundUnder(pointer);
  return "at" in under ? under.at : world.planeUnder(pointer, y);
}

/**
 * A gesture of `handle` on `target`, grabbed at `pressedAt`; null when
 * there is nothing to grab there (neither ground nor the level plane
 * under the pointer) or the handle is not the target's (a dot on a
 * placeable without dots, the knob on one that does not turn, the middle
 * or the knob of a locked one).
 */
export function startGesture<Pose, Ref>(
  handle: GizmoHandle,
  target: GestureTarget<Pose, Ref>,
  pressedAt: ScreenPoint,
  world: GestureWorld,
  space: PoseSpace<Pose>,
): Gesture<Pose, Ref> | null {
  const { extent, bend } = target;
  if (handle === "dot" && extent === null) return null;
  if (handle === "turn" && !target.turns) return null;
  if (handle === "bend" && bend === undefined) return null;
  const point = target.point;
  if (handle === "point" && point === undefined) return null;
  if (handle !== "dot" && poseLocked(target)) return null;
  const centre = target.centre;
  // The point moves on its own level, so it stays at the height it has.
  const grab =
    handle === "point" && point !== undefined
      ? world.planeUnder(pressedAt, point.at.y)
      : handle === "turn" || handle === "bend"
        ? world.planeUnder(pressedAt, centre.y)
        : grabPoint(world, pressedAt, centre.y);
  if (grab === null) return null;

  const start = restingPreview(target);
  let now = start;
  let pending: { pointer: ScreenPoint; fine: boolean } | null = null;

  const offset = { x: centre.x - grab.x, z: centre.z - grab.z };
  const headingStart = space.headingOf(target.pose);
  const bearingStart = compassDeg(centre, grab);
  const dotStart = Math.max(
    MIN_DOT_M,
    Math.hypot(grab.x - centre.x, grab.z - centre.z),
  );
  const movedTo = space.startMove(target.pose);

  /** One try of the move at `pointer`: false when its ground has not
   *  loaded (try again), true otherwise (applied, or dropped). */
  const tryMove = (pointer: ScreenPoint, fine: boolean): boolean => {
    const under = world.groundUnder(pointer);
    if (!("at" in under)) return under.miss !== "not-loaded";
    let x = under.at.x + offset.x;
    let z = under.at.z + offset.z;
    if (fine) {
      x = Math.round(x * 2) / 2;
      z = Math.round(z * 2) / 2;
    }
    const pose = movedTo({ x, y: under.at.y, z });
    if (pose === null) return false;
    now = { ...now, pose };
    return true;
  };

  const apply = (pointer: ScreenPoint, fine: boolean): boolean => {
    if (handle === "move") return tryMove(pointer, fine);
    if (handle === "turn") {
      const p = world.planeUnder(pointer, centre.y);
      if (p === null) return true;
      const heading = turnedHeadingDeg(
        headingStart,
        bearingStart,
        compassDeg(centre, p),
        fine,
      );
      now = {
        ...now,
        pose: space.turned(target.pose, heading - headingStart),
      };
      return true;
    }
    if (handle === "point" && point !== undefined) {
      const p = world.planeUnder(pointer, point.at.y);
      if (p === null) return true;
      now = {
        ...now,
        pointAt: {
          x: p.x + point.at.x - grab.x,
          y: point.at.y,
          z: p.z + point.at.z - grab.z,
        },
      };
      return true;
    }
    if (handle === "bend" && bend !== undefined) {
      const p = world.planeUnder(pointer, centre.y);
      if (p === null) return true;
      now = {
        ...now,
        bendDeg: bentDeg(
          bend.deg,
          bearingStart,
          compassDeg(centre, p),
          fine,
          bend.maxDeg,
        ),
      };
      return true;
    }
    const p = grabPoint(world, pointer, centre.y);
    if (p === null || extent === null) return true;
    const d = Math.hypot(p.x - centre.x, p.z - centre.z);
    now = {
      ...now,
      value:
        extent.kind === "reach"
          ? draggedRadiusM(d, fine, extent)
          : extent.kind === "scale"
            ? draggedScale(d, fine, extent.ring, extent)
            : draggedSizeM(
                extent.value,
                dotStart,
                d,
                // A group's scale drag keeps to the gizmo's narrower range.
                target.members !== undefined
                  ? groupScaleBounds(extent.value, extent)
                  : extent,
              ),
    };
    return true;
  };

  return {
    handle,
    target,
    move(pointer, fine) {
      pending = apply(pointer, fine) ? null : { pointer, fine };
    },
    retry() {
      if (pending === null) return;
      if (apply(pending.pointer, pending.fine)) pending = null;
    },
    waiting: () => pending !== null,
    preview: () => now,
    edit() {
      if (handle === "point") {
        const to = now.pointAt;
        const from = start.pointAt;
        if (to === undefined || point === undefined || from === undefined) {
          return null;
        }
        if (to.x === from.x && to.y === from.y && to.z === from.z) return null;
        const at = point.local(to);
        return at === null ? null : { kind: "point", ref: target.ref, at };
      }
      if (handle === "bend") {
        const deg = now.bendDeg;
        return deg === undefined || deg === start.bendDeg
          ? null
          : { kind: "bend", ref: target.ref, deg };
      }
      if (handle === "dot") {
        const value = now.value;
        return value === null || value === start.value
          ? null
          : { kind: "extent", ref: target.ref, value };
      }
      if (space.same(now.pose, start.pose)) return null;
      return { kind: "pose", ref: target.ref, pose: now.pose };
    },
  };
}

/** A key that edits the pose: a nudge, a turn, a lift. */
type PoseKey = Extract<SceneKey, { kind: "nudge" | "turn" | "lift" }>;

/** One hold of the keys: what it shows meanwhile and the one edit it
 *  writes when they are let go. */
export interface KeyGesture<Pose, Ref> {
  readonly target: GestureTarget<Pose, Ref>;
  /** A press, or a repeat of a held key. */
  press(key: PoseKey): void;
  preview(): GesturePreview<Pose>;
  /** The edit to write, or null when nothing changed. */
  edit(): GestureEdit<Pose, Ref> | null;
}

/**
 * A hold of the keys on `target`: each press applied in turn to the pose
 * it reached - a nudge keeps the height above the ground, a turn turns about up what turns, a lift raises what
 * lifts (a station's height is the ground's: a lift leaves it).
 */
export function startKeyGesture<Pose, Ref>(
  target: GestureTarget<Pose, Ref>,
  space: PoseSpace<Pose>,
): KeyGesture<Pose, Ref> {
  let pose = target.pose;
  return {
    target,
    press(key) {
      if (key.kind === "nudge") {
        pose = space.nudged(pose, key.eastM, key.northM);
      } else if (key.kind === "turn") {
        if (target.turns) pose = space.turned(pose, key.deg);
      } else if (target.lifts) {
        pose = space.lifted(pose, key.m);
      }
    },
    preview: () => ({ ...restingPreview(target), pose }),
    edit() {
      if (space.same(pose, target.pose)) return null;
      return { kind: "pose", ref: target.ref, pose };
    },
  };
}
