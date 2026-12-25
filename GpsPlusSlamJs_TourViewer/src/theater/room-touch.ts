/**
 * What fingers on the picture of the room mean: a tap, one that drags a
 * figure, or two that size and turn it. It moves nothing itself.
 *
 * Sidecar: `room-touch.ts.md`.
 */

/** Where a finger is on the picture, px from its corner, and how large that
 *  is. */
export interface Finger {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface RoomAsks {
  readonly tap: (at: Finger) => void;
  /** One finger that landed at `from` began to move. `false`: there is
   *  nothing to drag. */
  readonly grab: (from: Finger) => boolean;
  readonly drag: (at: Finger) => void;
  readonly drop: () => void;
  /** A second finger landed. `false`: there is nothing to size. */
  readonly pinch: () => boolean;
  /** `times` as far apart as they were, and `turn` radians round, clockwise
   *  on the screen. */
  readonly size: (times: number, turn: number) => void;
  readonly pinched: () => void;
  /** The browser took the finger: nothing was meant. */
  readonly cancel: () => void;
}

/** A finger that moved less than this is a tap, px. */
const TAP_PX = 8;
/** Two fingers that only size turn a little, and the other way round. */
const DEAD = { turn: 0.12, size: 0.04 } as const;
/** Nearer than this the way between two fingers says nothing, px. */
const APART_PX = 10;

/** What is left of `v` beyond `dead`, so that nothing jumps there. */
const beyond = (v: number, dead: number): number =>
  Math.sign(v) * Math.max(0, Math.abs(v) - dead);

const TURN = 2 * Math.PI;

type Doing =
  | { readonly is: "press"; readonly from: Finger }
  | { readonly is: "drag" }
  | {
      readonly is: "pinch";
      readonly apart: number;
      /** The last angle between the two, and how far it went in all. */
      angle: number;
      turn: number;
    }
  /** Whatever comes until all are lifted means nothing. */
  | { readonly is: "nothing" };

export function onRoom(area: HTMLElement, asks: RoomAsks): void {
  const fingers = new Map<number, Finger>();
  let doing: Doing = { is: "nothing" };

  const at = (e: PointerEvent): Finger => {
    const { left, top, width, height } = area.getBoundingClientRect();
    return { x: e.clientX - left, y: e.clientY - top, width, height };
  };
  function between(): { readonly apart: number; readonly angle: number } {
    const [a, b] = [...fingers.values()];
    const [x, y] = [b!.x - a!.x, b!.y - a!.y];
    return { apart: Math.hypot(x, y), angle: Math.atan2(y, x) };
  }
  function end(): void {
    const { is } = doing;
    doing = { is: "nothing" };
    if (is === "drag") asks.drop();
    if (is === "pinch") asks.pinched();
  }

  area.addEventListener("pointerdown", (e) => {
    // The first one on the glass: any other has gone without a word.
    if (e.isPrimary) {
      end();
      fingers.clear();
    }
    area.setPointerCapture(e.pointerId);
    const finger = at(e);
    fingers.set(e.pointerId, finger);
    if (fingers.size === 1) doing = { is: "press", from: finger };
    if (fingers.size !== 2) return;
    end();
    const { apart, angle } = between();
    if (apart >= APART_PX && asks.pinch()) {
      doing = { is: "pinch", apart, angle, turn: 0 };
    }
  });
  area.addEventListener("pointermove", (e) => {
    if (!fingers.has(e.pointerId)) return;
    const finger = at(e);
    fingers.set(e.pointerId, finger);
    if (doing.is === "press") {
      const { from } = doing;
      if (Math.hypot(finger.x - from.x, finger.y - from.y) < TAP_PX) return;
      doing = { is: asks.grab(from) ? "drag" : "nothing" };
    }
    if (doing.is === "drag") asks.drag(finger);
    if (doing.is !== "pinch" || fingers.size < 2) return;
    const { apart, angle } = between();
    if (apart < APART_PX) return;
    // The short way: from one move to the next nobody turns by half.
    const step = angle - doing.angle;
    doing.turn += step - TURN * Math.round(step / TURN);
    doing.angle = angle;
    const size = beyond(Math.log(apart / doing.apart), DEAD.size);
    asks.size(Math.exp(size), beyond(doing.turn, DEAD.turn));
  });
  const lift = (e: PointerEvent, isMeant: boolean): void => {
    if (!fingers.delete(e.pointerId)) return;
    if (!isMeant && doing.is !== "press") {
      doing = { is: "nothing" };
      asks.cancel();
    }
    if (isMeant && doing.is === "press") asks.tap(doing.from);
    end();
  };
  area.addEventListener("pointerup", (e) => lift(e, true));
  for (const type of ["pointercancel", "lostpointercapture"] as const) {
    area.addEventListener(type, (e) => lift(e, false));
  }
  area.addEventListener("contextmenu", (e) => e.preventDefault());
}
