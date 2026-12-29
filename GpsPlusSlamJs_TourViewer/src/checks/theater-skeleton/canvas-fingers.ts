/**
 * What fingers and a mouse on the canvas mean: one that lands on a thing
 * drags it, one on empty ground pans, two zoom, and one that does not move
 * taps.
 *
 * Sidecar: `canvas-fingers.ts.md`.
 */

import type { Place } from "./canvas-view";

interface FingerWork<Hit> {
  /** What is under a finger that lands; `null`: empty ground. */
  readonly hitAt: (at: Place, isTouch: boolean) => Hit | null;
  /** Whether a hit can be dragged; else the finger pans. */
  readonly canDrag: (hit: Hit) => boolean;
  /** So far it was dragged from where it landed, in pixels, and where the
   *  finger is. */
  readonly drag: (hit: Hit, by: Place, at: Place) => void;
  /** The finger let go, or a second one came. */
  readonly dragEnd: (hit: Hit) => void;
  readonly pan: (by: Place) => void;
  readonly pinch: (
    from: readonly [Place, Place],
    to: readonly [Place, Place],
  ) => void;
  readonly tap: (hit: Hit | null) => void;
}

/** A finger that stays within this way taps, pixels. */
const STILL = { touch: 8, mouse: 4 } as const;

interface Finger<Hit> {
  readonly landed: Place;
  now: Place;
  hit: Hit | null;
  readonly still: number;
  /** It went further than a tap does, or had company. */
  hasMoved: boolean;
}

export interface CanvasFingers {
  down(id: number, at: Place, isTouch: boolean): void;
  move(id: number, at: Place): void;
  up(id: number): void;
  /** Ends a drag now; its finger pans from then on. */
  letGo(): void;
  /** How many are down. */
  readonly count: () => number;
}

export function createCanvasFingers<Hit>(work: FingerWork<Hit>): CanvasFingers {
  const fingers = new Map<number, Finger<Hit>>();
  const isDragging = ({ hit, hasMoved }: Finger<Hit>): boolean =>
    hasMoved && hit !== null && work.canDrag(hit);

  /** What it dragged stays where it is, and it holds nothing any more. */
  function release(finger: Finger<Hit>): void {
    if (isDragging(finger)) work.dragEnd(finger.hit!);
    finger.hit = null;
    finger.hasMoved = true;
  }

  return {
    down(id, at, isTouch) {
      // A third one has no meaning.
      if (fingers.size >= 2) return;
      const isFirst = fingers.size === 0;
      for (const other of fingers.values()) release(other);
      fingers.set(id, {
        ...{ landed: at, now: at },
        hit: isFirst ? work.hitAt(at, isTouch) : null,
        still: isTouch ? STILL.touch : STILL.mouse,
        hasMoved: !isFirst,
      });
    },
    move(id, at) {
      const finger = fingers.get(id);
      if (finger === undefined) return;
      const before = finger.now;
      const other = [...fingers].find(([key]) => key !== id)?.[1];
      if (other !== undefined) {
        finger.now = at;
        work.pinch([before, other.now], [at, other.now]);
        return;
      }
      const { landed, still } = finger;
      const by = { x: at.x - landed.x, y: at.y - landed.y };
      if (!finger.hasMoved && Math.hypot(by.x, by.y) < still) return;
      // The way within which it still could have been a tap counts as well.
      finger.hasMoved = true;
      finger.now = at;
      if (isDragging(finger)) work.drag(finger.hit!, by, at);
      else work.pan({ x: at.x - before.x, y: at.y - before.y });
    },
    up(id) {
      const finger = fingers.get(id);
      if (finger === undefined) return;
      fingers.delete(id);
      if (finger.hasMoved) release(finger);
      else work.tap(finger.hit);
    },
    letGo() {
      for (const finger of fingers.values()) release(finger);
    },
    count: () => fingers.size,
  };
}
