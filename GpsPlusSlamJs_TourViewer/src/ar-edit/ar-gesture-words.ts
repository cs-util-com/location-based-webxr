/**
 * The words the fingers' gestures show over the camera: the value that
 * changes, and one hint for a gesture nobody made yet.
 *
 * @see ar-gesture-words.ts.md
 */
import type { ArEditKind, ArItemPose } from "./ar-gesture.js";
import type { ArItem } from "./ar-item.js";
import { groundDistanceM, type ArView } from "./ar-view.js";

const metres = (m: number): string => `${m.toFixed(m < 10 ? 2 : 1)} m`;

/** A height over the ground, or how deep in it. */
function height(liftM: number): string {
  const cm = Math.round(-liftM * 100);
  if (cm <= 0) return metres(Math.max(0, liftM));
  return `${cm < 100 ? `${cm} cm` : metres(-liftM)} in the ground`;
}

/** The value that changes, in words as short as they get. */
export function valueText(
  kind: ArEditKind,
  view: ArView,
  from: ArItemPose,
  now: ArItemPose,
): string {
  switch (kind) {
    case "move":
      return metres(groundDistanceM(view, now));
    case "size":
      return metres(now.sizeM);
    case "lift":
      return height(now.liftM);
    case "turn": {
      const by = now.headingDeg - from.headingDeg;
      return `${Math.round(by - 360 * Math.round(by / 360))}°`;
    }
  }
}

/** What an item lets the fingers change. */
export type ItemAbilities = Pick<ArItem, "turns" | "sizes" | "lifts" | "sinks">;

/** Whether the item has what `kind` changes. */
export function hasEdit(item: ItemAbilities, kind: ArEditKind): boolean {
  switch (kind) {
    case "move":
      return true;
    case "turn":
      return item.turns;
    case "size":
      return item.sizes;
    case "lift":
      return item.lifts;
  }
}

/** One hint per gesture, in the order they are taught. */
export const GESTURE_HINTS: readonly (readonly [ArEditKind, string])[] = [
  ["move", "Drag with one finger to move it."],
  ["turn", "Twist two fingers to turn it."],
  ["size", "Pinch to change its size."],
  ["lift", "Slide two fingers up or down to change its height."],
];

/** The lift's hint for an item that can be pushed into the ground. */
const SINKS_HINT =
  "Slide two fingers up or down to change its height, also into the ground.";

/** The hint for the first gesture this item has and nobody used yet; ""
 *  once all were. */
export function nextHint(
  item: ItemAbilities,
  used: readonly ArEditKind[],
): string {
  const next = GESTURE_HINTS.find(
    ([kind]) => hasEdit(item, kind) && !used.includes(kind),
  );
  if (next === undefined) return "";
  const [kind, hint] = next;
  return kind === "lift" && item.sinks ? SINKS_HINT : hint;
}
