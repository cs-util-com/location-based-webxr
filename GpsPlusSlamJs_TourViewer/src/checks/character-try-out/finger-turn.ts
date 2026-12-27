/**
 * What the fingers on the figure ask of it: one turns the head or the whole
 * figure, two tilt the head.
 *
 * Sidecar: `finger-turn.ts.md`.
 */

import type { GestureEvent, Touch } from "../../ar-edit/ar-gesture";
import { wrapAngle } from "../../angle-easing";
import {
  dragged,
  REST,
  twisted,
  type FigurePart,
  type HeadAngles,
} from "./head-angles";

interface FingerTurn {
  send(event: GestureEvent): void;
  /** Where the fingers want the head; `null` when none is down. */
  held(): HeadAngles | null;
}

/** The turn of the line from one finger to the other, clockwise. */
const slope = (a: Touch, b: Touch): number => Math.atan2(b.y - a.y, b.x - a.x);

/** `partAt` says what is touched at a height of the screen, `spanPx` how tall
 *  the figure is there. */
export function createFingerTurn({
  partAt,
  spanPx,
}: {
  readonly partAt: (y: number) => FigurePart;
  readonly spanPx: () => number;
}): FingerTurn {
  const now = new Map<number, Touch>();
  /** Where the fingers and the figure were when their number last changed. */
  let landed = new Map<number, Touch>();
  let from = REST;
  let part: FigurePart = "head";
  let wanted = REST;

  function begin(): void {
    landed = new Map(now);
    from = wanted;
  }

  function moved(): void {
    const ids = [...now.keys()];
    const [a, b] = ids.map((id) => now.get(id)!);
    const [a0, b0] = ids.map((id) => landed.get(id)!);
    if (a === undefined || a0 === undefined) return;
    wanted =
      b === undefined || b0 === undefined
        ? dragged(part, from, { x: a.x - a0.x, y: a.y - a0.y }, spanPx())
        : twisted(from, wrapAngle(slope(a, b) - slope(a0, b0)));
  }

  return {
    send(event) {
      if (event.kind === "move") {
        for (const touch of event.touches) {
          if (now.has(touch.id)) now.set(touch.id, touch);
        }
        moved();
        return;
      }
      if (event.kind === "down") {
        if (now.size === 0) {
          wanted = REST;
          part = partAt(event.touch.y);
        }
        now.set(event.touch.id, event.touch);
      } else if (event.kind === "reset") {
        now.clear();
      } else {
        now.delete(event.id);
      }
      begin();
    },
    held: () => (now.size === 0 ? null : wanted),
  };
}
