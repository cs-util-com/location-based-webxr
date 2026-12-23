// The reader's hand on the map: what can be dragged, by finger, mouse or keys.

import { V, type Pair, type Point } from "./geometry";
import type { View } from "./view";

/** Steps in the plan that look alike to every side of the picture. */
const STEPS = new Map<string, Pair>([
  ["ArrowLeft", [-0.7, -0.7]],
  ["ArrowRight", [0.7, 0.7]],
  ["ArrowUp", [1.2, -1.2]],
  ["ArrowDown", [-1.2, 1.2]],
]);

type Press = Pick<KeyboardEvent, "key"> &
  Partial<Pick<KeyboardEvent, "altKey" | "ctrlKey" | "metaKey">>;

/**
 * Where an arrow key moves something to; null for any other key, and for the
 * browser's own shortcuts, such as Alt and the left arrow for "back".
 */
export function stepFrom(
  { x, y }: Point,
  { key, altKey, ctrlKey, metaKey }: Press,
): Point | null {
  if (altKey || ctrlKey || metaKey) {
    return null;
  }
  const step = STEPS.get(key);
  return step ? V(x + step[0], y + step[1]) : null;
}

/** The place of the plan under the pointer. */
export function placeUnder(
  view: View,
  canvas: HTMLElement,
  { clientX, clientY }: MouseEvent,
): Point {
  const box = canvas.getBoundingClientRect();
  return view.planAt(clientX - box.left, clientY - box.top);
}

interface Draggable {
  grip: HTMLElement;
  canvas: HTMLElement;
  view: View;
  /** Where the thing is, and where the reader wants it. */
  get: () => Point;
  set: (p: Point) => void;
  /** The reader takes hold of it, with the pointer or a key. */
  onTouch: () => void;
  /** The pointer takes it or lets it go. */
  onHold: (isHeld: boolean) => void;
}

export function makeDraggable(thing: Draggable): void {
  const { grip, view, canvas } = thing;
  let finger: number | null = null;
  /** From the pointer to the thing, so that it does not jump to the finger. */
  let gap = V(0, 0);

  grip.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) {
      return;
    }
    finger = event.pointerId;
    grip.setPointerCapture(finger);
    const p = placeUnder(view, canvas, event);
    thing.onTouch();
    thing.onHold(true);
    const { x, y } = thing.get();
    gap = V(x - p.x, y - p.y);
  });
  grip.addEventListener("pointermove", (event) => {
    if (event.pointerId === finger) {
      const { x, y } = placeUnder(view, canvas, event);
      thing.set(view.inside(V(x + gap.x, y + gap.y)));
    }
  });
  // A grip that is hidden during a drag only gets the last of these.
  const ends = ["pointerup", "pointercancel", "lostpointercapture"] as const;
  for (const name of ends) {
    grip.addEventListener(name, (event) => {
      if (event.pointerId === finger) {
        finger = null;
        thing.onHold(false);
      }
    });
  }
  grip.addEventListener("keydown", (event) => {
    const goal = stepFrom(thing.get(), event);
    if (goal) {
      event.preventDefault();
      thing.onTouch();
      thing.set(view.inside(goal));
    }
  });
}
