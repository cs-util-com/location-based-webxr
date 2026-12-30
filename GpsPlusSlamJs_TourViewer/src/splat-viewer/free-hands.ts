/**
 * Hands that move freely through a splat, in one of three ways: two thumbs
 * (the left one moves, the right one looks), one finger (it looks, and glides
 * ahead when held still), or the place turned in the hand. A double tap goes
 * to what was tapped, in all three.
 *
 * @see free-hands.ts.md
 */

import type { PathPose } from "./walk-path.js";
import {
  goneTo,
  kept,
  moved,
  pivotCloser,
  pivotIn,
  type Place,
  topSpeedIn,
  turned,
  turnedRound,
} from "./free-move.js";
import {
  type Free,
  type FreeWay,
  phaseOf,
  viewerActions as A,
  type ViewerState,
} from "./viewer-slice.js";

type ViewerAction = ReturnType<(typeof A)[keyof typeof A]>;

/** What is in the picture now. */
export interface Shown {
  readonly view: PathPose;
  /** The tangents of half the angles of view, to the side and up. */
  readonly half: { readonly side: number; readonly up: number };
  readonly place: Place;
}

export interface FreeHandsDeps {
  /** The picture. */
  readonly view: HTMLElement;
  /** Shown where the moving thumb came down; its knob is the first child. */
  readonly stick: HTMLElement;
  /** Shown where a finger is held still and glides ahead. */
  readonly glide: HTMLElement;
  readonly win: Window;
  readonly store: {
    getState(): ViewerState;
    dispatch(action: ViewerAction): unknown;
    subscribe(listener: () => void): () => void;
  };
  /** Null while there is no picture. */
  readonly shown: () => Shown | null;
  /** For a page without a choice of ways: a double tap in `glide` also changes
   *  to `turn`, round what was tapped, and a finger held still longer glides
   *  ahead again. */
  readonly turnAtTap?: boolean;
  /** For a page without a button to leave the walk: a finger, the wheel or a
   *  key does, and moves in `glide` from there. */
  readonly leavesAtTouch?: boolean;
  /** A hand is on it, or was lifted: the page looks again. */
  readonly onChange: () => void;
}

export interface FreeHands {
  /** Leaves the walk where the camera is. */
  start(): void;
  choose(way: FreeWay): void;
  /** What a held stick, finger or key does in `dt` seconds. */
  tick(dt: number): void;
  /** A finger is down or a key is held. */
  busy(): boolean;
  dispose(): void;
}

const HOLD_MS = 280;
/** Longer, where holding still ends the turning round a thing: whoever only
 *  thinks before they drag must not lose it. */
const HOLD_TURNING_MS = 700;
/** Pixels a finger may tremble. */
const STILL_PX = 8;
/** Pixels to the rim of the stick. */
const STICK_PX = 64;
/** A smaller part of the way to the rim is no push. */
const STICK_REST = 0.12;
const TWICE = { withinMs: 380, withinPx: 40 } as const;
/** How near a double tap goes: turned round, a thing needs more room. */
const KEEP = {
  look: { share: 0.35, leastM: 0.6 },
  turn: { share: 0.6, leastM: 0.8 },
} as const;
/** rad/s by key. */
const KEY_TURN = 1.4;

interface Point {
  readonly x: number;
  readonly y: number;
}
interface Finger extends Point {
  readonly downAt: number;
  readonly first: Point;
  readonly moved: boolean;
}

/** `-` before the opposite. */
const KEYS = {
  w: ["ahead", 1],
  s: ["ahead", -1],
  d: ["right", 1],
  a: ["right", -1],
  e: ["up", 1],
  q: ["up", -1],
  arrowup: ["ahead", 1],
  arrowdown: ["ahead", -1],
  arrowleft: ["yaw", 1],
  arrowright: ["yaw", -1],
} as const;
type Key = keyof typeof KEYS;
const keyOf = (event: KeyboardEvent): Key | undefined => {
  const name = event.key.toLowerCase();
  return Object.hasOwn(KEYS, name) ? (name as Key) : undefined;
};

export function attachFreeHands(deps: FreeHandsDeps): FreeHands {
  const { view, win, store, onChange } = deps;
  const off = new AbortController();
  const { signal } = off;
  const fingers = new Map<number, Finger>();
  const held = new Set<Key>();
  let stick: { id: number; from: Point; x: number; y: number } | null = null;
  let glide: { id: number; speed: number } | null = null;
  let pair: (Point & { readonly apart: number }) | null = null;
  let tap: (Point & { readonly at: number }) | null = null;
  let timer = 0;

  /** The state while somebody moves freely and sees something. */
  const now = (): (Shown & { readonly free: Free }) | null => {
    const s = store.getState();
    const shown = deps.shown();
    return s.free === null || phaseOf(s) !== "view" || shown === null
      ? null
      : { ...shown, free: s.free };
  };
  const step = (place: Place, to: PathPose, pivotM?: number): void => {
    store.dispatch(
      A.movedFreely({
        view: kept(to, place),
        ...(pivotM === undefined ? {} : { pivotM }),
      }),
    );
  };
  /** The same, off the walk from now on where a touch leaves it. */
  const touched = (): ReturnType<typeof now> => {
    if (deps.leavesAtTouch === true && store.getState().free === null) {
      hands.start();
      hands.choose("glide");
    }
    return now();
  };
  const height = (): number => Math.max(1, view.clientHeight);

  /* ----- what is under the fingers ----- */

  const put = (el: HTMLElement, at: Point | undefined): void => {
    el.hidden = at === undefined;
    if (at === undefined) return;
    el.style.left = `${String(at.x)}px`;
    el.style.top = `${String(at.y)}px`;
  };
  const paint = (): void => {
    put(deps.stick, stick?.from);
    const knob = deps.stick.firstElementChild;
    if (stick !== null && knob !== null) {
      (knob as HTMLElement).style.transform =
        `translate(${String(stick.x * STICK_PX)}px, ${String(stick.y * STICK_PX)}px)`;
    }
    put(deps.glide, glide === null ? undefined : fingers.get(glide.id));
  };
  const letGo = (): void => {
    win.clearTimeout(timer);
    fingers.clear();
    held.clear();
    stick = glide = pair = tap = null;
    view.classList.remove("held");
    paint();
  };

  /* ----- fingers ----- */

  const twoOf = (): Point & { apart: number } => {
    const [a, b] = [...fingers.values()];
    if (a === undefined || b === undefined) return { x: 0, y: 0, apart: 20 };
    return {
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
      apart: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)),
    };
  };

  const byTwo = (before: NonNullable<typeof pair>): void => {
    const at = now();
    const after = (pair = twoOf());
    if (at === null) return;
    const { free, place, half } = at;
    const closer = Math.log(after.apart / before.apart);
    const [dx, dy] = [after.x - before.x, after.y - before.y];
    if (free.way === "turn") {
      // What is turned stays under the fingers.
      const metres = (2 * free.pivotM * half.up) / height();
      const pivotM = pivotCloser(place, free.pivotM, closer);
      const ahead = free.pivotM - pivotM;
      const by = { ahead, right: -dx * metres, up: dy * metres };
      step(place, moved(free.view, by), pivotM);
      return;
    }
    const speed = topSpeedIn(place);
    const metres = (speed * 2) / height();
    const ahead = closer * speed * 1.5;
    const by = { ahead, right: -dx * metres, up: dy * metres };
    step(place, moved(free.view, by));
  };

  const byOne = (dx: number, dy: number): void => {
    const at = now();
    if (at === null) return;
    const { free, place } = at;
    const [x, y] = [dx / height(), dy / height()];
    step(
      place,
      free.way === "turn"
        ? turnedRound(free.view, free.pivotM, -x * 4, -y * 3)
        : turned(free.view, x * 2.6, y * 1.7),
    );
  };

  view.addEventListener(
    "pointerdown",
    (event) => {
      if (event.button > 0) return;
      const at = touched();
      if (at === null) return;
      const { way } = at.free;
      view.setPointerCapture(event.pointerId);
      view.classList.add("held");
      const id = event.pointerId;
      const first = { x: event.clientX, y: event.clientY };
      fingers.set(id, {
        ...{ ...first, first, moved: false },
        downAt: event.timeStamp,
      });
      if (way === "thumbs" && event.pointerType !== "mouse") {
        if (stick === null && first.x < view.clientWidth / 2) {
          stick = { id, from: first, x: 0, y: 0 };
        }
      } else {
        glide = null;
        win.clearTimeout(timer);
        pair = fingers.size === 2 ? twoOf() : null;
        const leaves = way === "turn" && deps.turnAtTap === true;
        if ((way === "glide" || leaves) && fingers.size === 1) {
          timer = win.setTimeout(
            () => {
              const finger = fingers.get(id);
              if (finger === undefined || finger.moved) return;
              // First, because a change of the way lets every finger go.
              if (leaves) hands.choose("glide");
              fingers.set(id, { ...finger, moved: true });
              glide = { id, speed: 0 };
              paint();
              onChange();
            },
            leaves ? HOLD_TURNING_MS : HOLD_MS,
          );
        }
      }
      paint();
      onChange();
    },
    { signal },
  );

  view.addEventListener(
    "pointermove",
    (event) => {
      const id = event.pointerId;
      const before = fingers.get(id);
      if (before === undefined) return;
      const at = { x: event.clientX, y: event.clientY };
      const { first } = before;
      const gone = Math.hypot(at.x - first.x, at.y - first.y) >= STILL_PX;
      const isMoved = before.moved || gone;
      if (stick?.id === id) {
        const [x, y] = [at.x - stick.from.x, at.y - stick.from.y];
        const rim = Math.max(STICK_PX, Math.hypot(x, y));
        stick = { ...stick, x: x / rim, y: y / rim };
        fingers.set(id, { ...before, moved: isMoved });
        paint();
        onChange();
        return;
      }
      if (!isMoved) return;
      fingers.set(id, { ...before, ...at, moved: true });
      if (glide !== null) paint();
      if (pair !== null) byTwo(pair);
      // Beside the stick the other thumb looks; else one finger alone does.
      else if (fingers.size === 1 || stick !== null) {
        byOne(at.x - before.x, at.y - before.y);
      }
    },
    { signal },
  );

  /** Turns to the tapped thing and goes most of the way to it. */
  const goTo = ({ x, y }: Point): void => {
    const at = now();
    if (at === null) return;
    const { free, place, half } = at;
    const turns =
      free.way === "turn" || (free.way === "glide" && deps.turnAtTap === true);
    const gone = goneTo(
      place,
      at.view,
      {
        x: ((x / Math.max(1, view.clientWidth)) * 2 - 1) * half.side,
        y: (1 - (y / height()) * 2) * half.up,
      },
      turns ? KEEP.turn : KEEP.look,
    );
    if (gone === null) return;
    step(place, gone.view, gone.leftM);
    if (turns && free.way !== "turn") {
      store.dispatch(A.wayChosen({ way: "turn", pivotM: gone.leftM }));
    }
  };

  const up = (event: PointerEvent): void => {
    const finger = fingers.get(event.pointerId);
    if (finger === undefined) return;
    fingers.delete(event.pointerId);
    if (stick?.id === event.pointerId) stick = null;
    if (glide?.id === event.pointerId) glide = null;
    pair = null;
    // What is left of two fingers is no tap of its own.
    for (const [id, f] of fingers) fingers.set(id, { ...f, moved: true });
    if (fingers.size === 0) view.classList.remove("held");
    paint();
    const isTap =
      event.type === "pointerup" &&
      !finger.moved &&
      fingers.size === 0 &&
      event.timeStamp - finger.downAt < HOLD_MS;
    if (isTap) {
      const twice =
        tap !== null &&
        event.timeStamp - tap.at < TWICE.withinMs &&
        Math.hypot(tap.x - finger.x, tap.y - finger.y) < TWICE.withinPx;
      tap = twice ? null : { x: finger.x, y: finger.y, at: event.timeStamp };
      if (twice) goTo(finger);
    }
    onChange();
  };
  view.addEventListener("pointerup", up, { signal });
  view.addEventListener("pointercancel", up, { signal });

  /* ----- wheel and keys ----- */

  win.addEventListener(
    "wheel",
    (event) => {
      const at = touched();
      if (at === null) return;
      event.preventDefault();
      const { free, place } = at;
      // By lines in some browsers, by pixels in others. A pinch on a trackpad
      // arrives as a wheel with ctrl, in much smaller steps.
      const by =
        -event.deltaY *
        (event.deltaMode === 1 ? 33 : 1) *
        (event.ctrlKey ? 10 : 1);
      if (free.way === "turn") {
        const pivotM = pivotCloser(place, free.pivotM, by * 0.001);
        step(place, moved(free.view, { ahead: free.pivotM - pivotM }), pivotM);
        return;
      }
      step(place, moved(free.view, { ahead: by * 0.0012 * topSpeedIn(place) }));
    },
    { signal, passive: false },
  );
  win.addEventListener(
    "keydown",
    (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === "Escape") {
        if (now() !== null) store.dispatch(A.wentBack());
        return;
      }
      const key = keyOf(event);
      // A slider has its own use for the arrows.
      const slides =
        event.target instanceof HTMLInputElement &&
        event.key.startsWith("Arrow");
      if (key === undefined || slides || touched() === null) return;
      event.preventDefault();
      held.add(key);
      onChange();
    },
    { signal },
  );
  win.addEventListener(
    "keyup",
    (event) => {
      const key = keyOf(event);
      if (key !== undefined && held.delete(key)) onChange();
    },
    { signal },
  );
  win.addEventListener("blur", letGo, { signal });

  // Whoever changes the way or goes back, no finger or key of before counts.
  let way: FreeWay | undefined;
  const unsubscribe = store.subscribe(() => {
    const next = store.getState().free?.way;
    if (next === way) return;
    way = next;
    letGo();
  });

  const hands: FreeHands = {
    start: () => {
      const shown = deps.shown();
      if (shown === null) return;
      const { view: from, place } = shown;
      store.dispatch(A.freed({ view: from, pivotM: pivotIn(place, from) }));
    },
    choose: (chosen) => {
      const at = now();
      if (at === null) return;
      const pivotM = pivotIn(at.place, at.free.view);
      store.dispatch(A.wayChosen({ way: chosen, pivotM }));
    },
    tick: (dt) => {
      const at = now();
      if (at === null) return;
      const { place } = at;
      const speed = topSpeedIn(place);
      let to = at.free.view;
      if (stick !== null && Math.hypot(stick.x, stick.y) >= STICK_REST) {
        // A little push is slow, all of it is fast.
        const metres = Math.hypot(stick.x, stick.y) * speed * dt;
        to = moved(to, { ahead: -stick.y * metres, right: stick.x * metres });
      }
      if (glide !== null) {
        glide.speed = Math.min(speed, glide.speed + speed * 1.2 * dt);
        to = moved(to, { ahead: glide.speed * dt });
      }
      if (held.size > 0) {
        const by = { ahead: 0, right: 0, up: 0, yaw: 0 };
        for (const key of held) by[KEYS[key][0]] += KEYS[key][1];
        const yaw = by.yaw * KEY_TURN * dt;
        const metres = speed * dt;
        to = moved(
          at.free.way === "turn"
            ? turnedRound(to, at.free.pivotM, -yaw, 0)
            : turned(to, yaw, 0),
          {
            ahead: by.ahead * metres,
            right: by.right * metres,
            up: by.up * metres,
          },
        );
      }
      if (to !== at.free.view) step(place, to);
    },
    busy: () => fingers.size > 0 || held.size > 0,
    dispose: () => {
      win.clearTimeout(timer);
      unsubscribe();
      off.abort();
    },
  };
  return hands;
}
