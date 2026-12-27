/**
 * The fingers on the lanes of the open strip: tells a tap from a pull, a
 * slide, a scroll and two fingers that zoom, and hands on what is meant.
 *
 * Sidecar: `strip-fingers.ts.md`.
 */

import { nearS, pinch, type Pair, type View } from "./strip-view";
import type { StripCamera } from "./strip-camera";
import { isPulled, type LaneTarget } from "./strip-targets";
import type { SpeechSpot } from "./speech-spots";

export type Target =
  | LaneTarget
  /** The time marks above the lanes. */
  | { readonly is: "ruler" }
  /** A pin, by its place among those that are drawn. */
  | { readonly is: "pin"; readonly n: number }
  /** A button or a name, which hears its own tap. */
  | { readonly is: "button" };

/** A finger that moved less than this is a tap, px. */
const TAP_PX = 8;
/** On something that can be pulled it is known sooner. */
const PULL_PX = 4;
/** A finger this near to the edge pushes the lanes on, px and px a second. */
const EDGE_PX = 30;
const PUSH_PX_S = 150;
/** How fast a finger was is measured over its last ms. */
const PATH_MS = 90;
/** One that rested so long before it was lifted does not slide on, ms. */
const REST_MS = 60;
/** The browser tells of a tap within so many ms after the finger is gone; of
 *  one that rested for long it never does. */
const CLICK_MS = 120;

interface FingerAsks {
  /** The first finger is down on something else than a button. */
  readonly down: () => void;
  /** Takes hold of a speech; `false`: it may not be changed now. */
  readonly grab: (spot: SpeechSpot) => boolean;
  readonly pull: (byS: number, nearS: number) => void;
  readonly drop: () => void;
  readonly letBe: () => void;
  /** The play head goes to `x`; `isHeld`: the finger is still down. */
  readonly scrub: (x: number, isHeld: boolean) => void;
  /** All fingers are gone, and have changed nothing. `isTaken`: the phone took
   *  the last one away. */
  readonly rest: (isTaken: boolean) => void;
}

interface FingerOptions {
  readonly camera: StripCamera;
  /** px from the left end of the lanes. */
  readonly xOf: (e: MouseEvent) => number;
  readonly targetOf: (e: MouseEvent) => Target;
  /** What goes up and down when not all lanes fit. */
  readonly rows: () => HTMLElement | null;
  /** The lanes have a view of their own now, and may be touched. */
  readonly isOn: () => boolean;
  readonly on: FingerAsks;
}

export interface StripFingers {
  isDown(): boolean;
  /** What the last finger tapped, once: a click that comes after it is told
   *  of the box that held the finger, and not of what lies in it. `slid`: it
   *  was no tap. */
  tapped(): { readonly target: Target; readonly x: number } | "slid" | null;
  /** Another look or another scene: no finger holds anything. */
  reset(): void;
  frame(dt: number): void;
}

interface Hand {
  /** Where each finger is, px. */
  readonly xs: Map<number, number>;
  target: Target;
  readonly y0: number;
  /** It caught lanes that were sliding: that is no tap. */
  readonly isCatch: boolean;
  is: "wait" | "edit" | "head" | "pan" | "rows" | "pinch";
  x0: number;
  x: number;
  view0: View;
  was: Pair;
  top0: number;
  path: readonly { readonly x: number; readonly ms: number }[];
}

/** Listens on `area`, which has to stay on the page while a finger is down. */
export function listenToFingers(
  area: HTMLElement,
  { camera, xOf, targetOf, rows, isOn, on }: FingerOptions,
): StripFingers {
  let hand: Hand | null = null;
  let last: { target: Target; x: number } | "slid" | null = null;
  let waits: ReturnType<typeof setTimeout> | undefined;

  const pair = ({ xs }: Hand): Pair => {
    const [a = 0, b = 0] = [...xs.values()];
    return { x: (a + b) / 2, apart: Math.abs(a - b) };
  };
  const holds = (e: PointerEvent): void => area.setPointerCapture(e.pointerId);

  function pullOn({ x, x0, view0 }: Hand): void {
    const view = camera.view();
    const byS = (x - x0) / view.perS + view.start - view0.start;
    on.pull(byS, nearS(view));
  }

  function second(h: Hand, e: PointerEvent, x: number): void {
    // A finger that changes something is not disturbed by another one.
    if (h.is === "edit" || h.is === "head" || h.xs.size > 1) return;
    holds(e);
    h.xs.set(e.pointerId, x);
    if (h.target.is === "button") {
      // Together they mean the lanes, and not the button.
      h.target = { is: "empty" };
      on.down();
    }
    Object.assign(h, { is: "pinch", was: pair(h), view0: camera.view() });
  }
  function down(e: PointerEvent): void {
    if (!isOn()) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const x = xOf(e);
    if (hand !== null && e.isPrimary === false) return second(hand, e, x);
    // The end of the last one was never told.
    reset();
    settle();
    const isCatch = camera.stop();
    const target = targetOf(e);
    hand = {
      ...{ xs: new Map([[e.pointerId, x]]), target, isCatch, is: "wait" },
      ...{ x0: x, x, y0: e.clientY, view0: camera.view(), path: [] },
      ...{ was: { x, apart: 0 }, top0: rows()?.scrollTop ?? 0 },
    };
    // A button is asked by the browser itself; anything else in the lanes may
    // be made anew under the finger.
    if (target.is === "button") return;
    holds(e);
    on.down();
  }

  /** A finger that waited has moved: what for? */
  function begin(h: Hand, e: PointerEvent, x: number): void {
    const { target } = h;
    const [dx, dy] = [Math.abs(x - h.x0), Math.abs(e.clientY - h.y0)];
    const box = rows();
    const canScroll = box !== null && box.scrollHeight > box.clientHeight;
    if (target.is !== "ruler" && canScroll && dy >= TAP_PX && dy > dx) {
      h.is = "rows";
    } else if (isSpeech(target) && isPulled(target, camera.view())) {
      if (dx < PULL_PX || (canScroll && dy > dx)) return;
      h.is = on.grab(target.spot) ? "edit" : "pan";
    } else if (dx < TAP_PX) return;
    else h.is = target.is === "ruler" ? "head" : "pan";
    holds(e);
    Object.assign(h, { x0: x, view0: camera.view() });
  }
  function move(e: PointerEvent): void {
    const h = hand;
    if (h === null || !h.xs.has(e.pointerId)) return;
    const x = xOf(e);
    h.xs.set(e.pointerId, x);
    h.x = x;
    if (h.is === "wait") begin(h, e, x);
    if (h.is === "wait") return;
    if (h.is === "pinch") {
      return camera.look(pinch(h.view0, h.was, pair(h), camera.room()));
    }
    if (h.is === "edit") return pullOn(h);
    if (h.is === "head") return on.scrub(x, true);
    if (h.is === "rows") {
      rows()!.scrollTop = h.top0 + h.y0 - e.clientY;
      return;
    }
    const now = e.timeStamp;
    h.path = [...h.path.filter(({ ms }) => now - ms < PATH_MS), { x, ms: now }];
    const { start, perS } = h.view0;
    camera.look({ start: start - (x - h.x0) / perS, perS });
  }

  /** How fast the lanes were when the finger left them, px a second. */
  function speedOf({ path }: Hand, nowMs: number): number {
    const [first, end] = [path[0], path.at(-1)];
    if (!first || !end || end.ms <= first.ms) return 0;
    if (nowMs - end.ms > REST_MS) return 0;
    return (-1000 * (end.x - first.x)) / (end.ms - first.ms);
  }
  /** `isDone`: it was lifted, and not taken away by the phone. */
  function up(e: PointerEvent, isDone: boolean): void {
    const h = hand;
    if (h === null || !h.xs.has(e.pointerId)) return;
    if (h.is === "pinch") {
      h.xs.delete(e.pointerId);
      // The one that stays goes on moving the lanes.
      const [x = 0] = h.xs.values();
      const view0 = camera.view();
      Object.assign(h, { is: "pan", x0: x, x, view0, path: [] });
      return;
    }
    hand = null;
    // Of a mouse the browser tells a click after a pull as well.
    last = "slid";
    if (h.is === "edit") return isDone ? on.drop() : on.letBe();
    if (h.is === "wait" && isDone && !h.isCatch) {
      last = { target: h.target, x: h.x0 };
      if (h.target.is === "button") return;
      waits = setTimeout(settle, CLICK_MS);
      return;
    }
    if (h.is === "head" && isDone) return on.scrub(h.x, false);
    if (h.is === "pan" && isDone) camera.slide(speedOf(h, e.timeStamp));
    if (h.target.is !== "button") on.rest(!isDone);
  }
  function reset(): void {
    const wasEdit = hand?.is === "edit";
    [hand, last] = [null, null];
    if (wasEdit) on.letBe();
  }
  /** The tap that was waited for never came. */
  function settle(): void {
    if (waits === undefined) return;
    clearTimeout(waits);
    waits = undefined;
    last = null;
    on.rest(false);
  }

  area.addEventListener("pointerdown", down);
  area.addEventListener("pointermove", move);
  area.addEventListener("pointerup", (e) => up(e, true));
  area.addEventListener("pointercancel", (e) => up(e, false));
  // A button does not hold its finger: a mouse may be let go anywhere.
  area.addEventListener("pointerleave", () => {
    if (hand?.is === "wait" && hand.target.is === "button") hand = null;
  });
  // A finger that rests asks the browser for its menu.
  area.addEventListener("contextmenu", (e) => {
    if (isOn()) e.preventDefault();
  });

  return {
    isDown: () => hand !== null,
    tapped() {
      clearTimeout(waits);
      waits = undefined;
      const was = last;
      last = null;
      return was;
    },
    reset() {
      clearTimeout(waits);
      waits = undefined;
      reset();
    },
    frame(dt) {
      if (hand?.is !== "edit") return;
      const { wide } = camera.room();
      const { x, x0 } = hand;
      const push = x > wide - EDGE_PX ? 1 : x < EDGE_PX ? -1 : 0;
      // Only a finger that has gone there on its own way pushes.
      if (push * (x - x0) <= TAP_PX) return;
      const { start, perS } = camera.view();
      camera.look({ start: start + (push * PUSH_PX_S * dt) / perS, perS });
      if (camera.view().start !== start) pullOn(hand);
    },
  };
}

const isSpeech = (target: Target): target is LaneTarget =>
  target.is === "speech" || target.is === "grip";
