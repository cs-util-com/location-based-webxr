/**
 * The browser's pointer events as the gestures' finger events. Moves are
 * gathered and told once per frame, all fingers together: told one by one,
 * two fingers in parallel would look like a pinch.
 *
 * @see ar-pointers.ts.md
 */
import type { ScreenPoint } from "../editor3d/gizmo-maths.js";
import type { GestureEvent, Touch, TouchTarget } from "./ar-gesture.js";

export interface GestureInput {
  /** Tells the moves gathered since the last call; once per frame. */
  flush(): void;
  dispose(): void;
}

/** Listens on `root`, which covers the screen. A finger that starts on a
 *  button inside it is the button's. */
export function listenToFingers(input: {
  readonly root: HTMLElement;
  readonly targetAt: (at: ScreenPoint) => TouchTarget;
  readonly send: (event: GestureEvent) => void;
}): GestureInput {
  const { root, targetAt, send } = input;
  const down = new Set<number>();
  const moved = new Map<number, Touch>();
  const touchOf = (e: PointerEvent): Touch => ({
    id: e.pointerId,
    x: e.clientX,
    y: e.clientY,
  });
  const flush = (): void => {
    if (moved.size === 0) return;
    const touches = [...moved.values()];
    moved.clear();
    send({ kind: "move", touches });
  };
  const onDown = (e: PointerEvent): void => {
    const onButton =
      e.target instanceof Element && e.target.closest("button") !== null;
    if (onButton || e.button !== 0) return;
    flush();
    // The first finger on an empty screen: any other has gone without a word.
    if (e.isPrimary) {
      for (const id of down) send({ kind: "up", id, timeMs: e.timeStamp });
      down.clear();
    }
    down.add(e.pointerId);
    const touch = touchOf(e);
    send({
      kind: "down",
      touch,
      timeMs: e.timeStamp,
      on: targetAt(touch),
    });
  };
  const onMove = (e: PointerEvent): void => {
    if (down.has(e.pointerId)) moved.set(e.pointerId, touchOf(e));
  };
  const onUp = (e: PointerEvent): void => {
    if (!down.delete(e.pointerId)) return;
    moved.set(e.pointerId, touchOf(e));
    flush();
    send({ kind: "up", id: e.pointerId, timeMs: e.timeStamp });
  };
  const onCancel = (e: PointerEvent): void => {
    if (!down.delete(e.pointerId)) return;
    moved.delete(e.pointerId);
    flush();
    send({ kind: "cancel", id: e.pointerId });
  };
  // On the window, so that a mouse that leaves the page still lets go.
  const page = root.ownerDocument.defaultView!;
  root.addEventListener("pointerdown", onDown);
  page.addEventListener("pointermove", onMove);
  page.addEventListener("pointerup", onUp);
  page.addEventListener("pointercancel", onCancel);
  return {
    flush,
    dispose(): void {
      root.removeEventListener("pointerdown", onDown);
      page.removeEventListener("pointermove", onMove);
      page.removeEventListener("pointerup", onUp);
      page.removeEventListener("pointercancel", onCancel);
    },
  };
}
