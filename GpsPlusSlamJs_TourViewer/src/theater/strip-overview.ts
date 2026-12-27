/**
 * The whole play above the lanes of the open strip, and in it the window that
 * the lanes show: slid, pulled at its ends, and tapped to play there.
 *
 * Sidecar: `strip-overview.ts.md`.
 */

import type { SeenPlay } from "./speech-editor";
import type { StripCamera } from "./strip-camera";
import { windowView, type View } from "./strip-view";

/** A lane as the overview draws it. */
interface OverviewLane {
  readonly actorId: string;
  /** A value for CSS. */
  readonly colour: string;
  readonly isMuted: boolean;
}

interface OverviewAsks {
  readonly down: () => void;
  /** Plays from this second. */
  readonly play: (s: number) => void;
  /** `isTaken`: the phone took the finger away. */
  readonly rest: (isTaken: boolean) => void;
  /** Another finger is on the lanes: they may not move under it. */
  readonly isBusy: () => boolean;
}

export interface Overview {
  readonly element: HTMLElement;
  draw(lanes: readonly OverviewLane[], play: SeenPlay): void;
  /** Every frame: the window and the play head. */
  frame(headS: number): void;
  /** A finger is on it. */
  isDown(): boolean;
  reset(): void;
}

/** The window is never drawn narrower, px. */
const WINDOW_PX = 36;
/** A finger that moved less is a tap, px. */
const TAP_PX = 4;
/** An end of the window is felt so far inside of it, or up to a sixth of it,
 *  and so far outside, px. */
const INSIDE_PX = 12;
const OUTSIDE_PX = 34;

function box(className: string, ...children: HTMLElement[]): HTMLElement {
  const element = document.createElement("div");
  element.className = className;
  element.append(...children);
  return element;
}
const mark = (className = ""): HTMLElement => {
  const element = document.createElement("i");
  element.className = className;
  return element;
};

export function createOverview(
  camera: StripCamera,
  on: OverviewAsks,
): Overview {
  const rows = box("whole-rows");
  const shown = box("window", mark(), mark());
  const head = mark("map-head");
  const element = box("overview", rows, shown);
  // It draws the same as the lanes: what it says is said there.
  element.setAttribute("aria-hidden", "true");
  let hand: {
    readonly id: number;
    readonly is: "window" | "left" | "right" | "away";
    readonly x0: number;
    readonly view0: View;
    isTap: boolean;
  } | null = null;
  let drawn = "";

  const span = (): { left: number; width: number } => {
    const { left, width } = rows.getBoundingClientRect();
    return { left, width: Math.max(1, width) };
  };
  /** The window as it is drawn, px from the left end of the rows. */
  function windowPx(width: number): { a: number; b: number } {
    const { totalS, wide } = camera.room();
    const { start, perS } = camera.view();
    const a = (start / totalS) * width;
    const b = Math.min(width, a + ((wide / perS) * width) / totalS);
    const less = Math.max(0, WINDOW_PX - (b - a)) / 2;
    return { a: a - less, b: b + less };
  }

  element.addEventListener("pointerdown", (e) => {
    if (hand !== null || on.isBusy()) return;
    element.setPointerCapture(e.pointerId);
    camera.stop();
    const { left, width } = span();
    const x = e.clientX - left;
    const { a, b } = windowPx(width);
    const inside = Math.min(INSIDE_PX, (b - a) / 6);
    const is =
      x < a + inside && x > a - OUTSIDE_PX
        ? "left"
        : x > b - inside && x < b + OUTSIDE_PX
          ? "right"
          : x < a || x > b
            ? "away"
            : "window";
    const view0 = camera.view();
    hand = { id: e.pointerId, is, x0: x, view0, isTap: true };
    on.down();
  });
  element.addEventListener("pointermove", (e) => {
    if (hand?.id !== e.pointerId) return;
    const { left, width } = span();
    const x = e.clientX - left;
    if (hand.isTap && Math.abs(x - hand.x0) < TAP_PX) return;
    hand.isTap = false;
    const room = camera.room();
    const perPx = room.totalS / width;
    const { start, perS } = hand.view0;
    const end = start + room.wide / perS;
    const byS = (x - hand.x0) * perPx;
    if (hand.is === "left") {
      camera.look(windowView(start + byS, end, true, room));
    } else if (hand.is === "right") {
      camera.look(windowView(start, end + byS, false, room));
    } else if (hand.is === "window") {
      camera.look({ start: start + byS, perS });
    } else camera.look({ start: x * perPx - (end - start) / 2, perS });
  });
  function up(e: PointerEvent, isDone: boolean): void {
    if (hand?.id !== e.pointerId) return;
    const { isTap, x0 } = hand;
    hand = null;
    if (!isDone || !isTap) return on.rest(!isDone);
    const { totalS } = camera.room();
    on.play(Math.min(totalS, Math.max(0, (x0 / span().width) * totalS)));
  }
  element.addEventListener("pointerup", (e) => up(e, true));
  element.addEventListener("pointercancel", (e) => up(e, false));
  element.addEventListener("contextmenu", (e) => e.preventDefault());

  const part = (s: number): string => `${(100 * s) / camera.room().totalS}%`;
  function spanOf(className: string, at: number, len: number): HTMLElement {
    const one = mark(className);
    one.style.left = part(at);
    one.style.width = part(len);
    return one;
  }

  return {
    element,
    draw(lanes, play) {
      element.style.setProperty("--n", String(lanes.length));
      const drawnRows = lanes.map(({ actorId, colour, isMuted }) => {
        const lane = play.lanes.find((one) => one.actorId === actorId);
        const row = box(
          isMuted ? "row muted" : "row",
          ...(lane?.takes ?? []).map(({ at, len }) => spanOf("of", at, len)),
          ...(lane?.speeches ?? []).map(({ at, len }) => spanOf("", at, len)),
        );
        row.style.setProperty("--colour", colour);
        return row;
      });
      rows.replaceChildren(...drawnRows, head);
      drawn = "";
    },
    frame(headS) {
      head.style.left = part(headS);
      const { start, perS } = camera.view();
      const { totalS, wide } = camera.room();
      const key = [start, perS, totalS, wide].join();
      if (key === drawn) return;
      drawn = key;
      const { a, b } = windowPx(span().width);
      shown.style.translate = `${a.toFixed(1)}px 0`;
      shown.style.width = `${(b - a).toFixed(1)}px`;
    },
    isDown: () => hand !== null,
    reset: () => void (hand = null),
  };
}
