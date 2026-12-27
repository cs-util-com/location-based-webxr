/**
 * Hands on the splat viewer: fingers, mouse, wheel and keys, turned into
 * steps of the store. One movement does one thing: a swipe walks or looks
 * round, never both, because that is what a stomach likes least.
 *
 * @see viewer-hands.ts.md
 */

import {
  goesByItself,
  phaseOf,
  runsOf,
  scaleOf,
  shownStretches,
  SIDE_STEP_M,
  viewerActions as A,
  type ViewerState,
} from "./viewer-slice.js";

type ViewerAction = ReturnType<(typeof A)[keyof typeof A]>;

export interface HandsDeps {
  /** The picture. */
  readonly view: HTMLElement;
  /** The walk's line with its dot, and the part of it the metres span. */
  readonly line: HTMLElement;
  readonly track: HTMLElement;
  /** Shown where a finger is held still: the view can be drawn up now. */
  readonly ring: HTMLElement;
  readonly win: Window;
  readonly store: {
    getState(): ViewerState;
    dispatch(action: ViewerAction): unknown;
  };
  /** Reduced motion: a place is leapt to, not walked to. */
  readonly calm: () => boolean;
  /** A hand is on it, or was lifted: the page looks again. */
  readonly onChange: () => void;
}

/** Where one can first stand in each stretch that can be shown. The start of
 *  another stretch would snap back to where the person already is. */
const stretchStarts = (s: ViewerState): number[] =>
  shownStretches(s).flatMap(({ fromM, toM }) => {
    const run = runsOf(s).find((r) => r.toM > fromM && r.fromM < toM);
    return run === undefined ? [] : [Math.max(run.fromM, fromM)];
  });

export interface Hands {
  /** What the held keys do in `dt` seconds. */
  tick(dt: number): void;
  /** A finger is down or a key is held. */
  busy(): boolean;
  /** The dot is dragged. */
  dragged(): boolean;
  dispose(): void;
}

/** Metres for a drag over the height of the picture: about ten steps. */
const SCREEN_M = 9;
const HOLD_MS = 350;
/** Pixels a finger may tremble. */
const STILL_PX = 8;

interface Point {
  readonly x: number;
  readonly y: number;
}
interface Pair extends Point {
  readonly apart: number;
}

type Gesture =
  | ({ kind: "none"; readonly timer: number } & Point)
  | ({ kind: "walk" | "look" } & Point)
  | { kind: "lift"; readonly startY: number }
  | ({ kind: "two" } & Pair)
  /** A finger left over from a pinch: it starts nothing new. */
  | { kind: "over" };

const KEYS = {
  ArrowUp: "forward",
  w: "forward",
  ArrowDown: "back",
  s: "back",
  ArrowLeft: "left",
  ArrowRight: "right",
  a: "step-left",
  d: "step-right",
  u: "up",
} as const;
type Held = (typeof KEYS)[keyof typeof KEYS];
const heldBy = ({ key }: KeyboardEvent): Held | undefined => {
  const name = key.length === 1 ? key.toLowerCase() : key;
  return Object.hasOwn(KEYS, name)
    ? KEYS[name as keyof typeof KEYS]
    : undefined;
};

export function attachHands(deps: HandsDeps): Hands {
  const { view, line, track, ring, win, store, calm, onChange } = deps;
  const dispatch = (action: ViewerAction): void => void store.dispatch(action);
  const off = new AbortController();
  const { signal } = off;
  const fingers = new Map<number, Point>();
  const held = new Set<Held>();
  let gesture: Gesture | null = null;
  /** The dot being dragged. */
  let scrub: (Point & { moved: boolean; beyond: boolean }) | null = null;

  const isOpen = (): boolean => phaseOf(store.getState()) === "view";
  /** Off the walk the hands are `free-hands.ts`'s. */
  const inView = (): boolean => isOpen() && store.getState().free === null;
  const hasLine = (): boolean => store.getState().pieces !== null;
  const height = (): number => Math.max(1, view.clientHeight);

  /* ----- along the walk, or nearer where there is none ----- */

  const go = (metres: number): void => {
    dispatch(
      hasLine() ? A.movedBy(metres) : A.cameNearer(Math.exp(metres * 0.12)),
    );
  };
  /** A drag, in pixels. From outside the stretch follows the hand. */
  const look = (dx: number, dy: number): void => {
    const sign = hasLine() ? 1 : -1;
    dispatch(
      A.turnedBy({
        yaw: (sign * dx * 2.6) / height(),
        pitch: (sign * dy) / height(),
      }),
    );
  };

  /* ----- fingers on the picture ----- */

  const pair = (): Pair => {
    const [a, b] = [...fingers.values()];
    if (a === undefined || b === undefined) return { x: 0, y: 0, apart: 0 };
    return {
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
      apart: Math.hypot(a.x - b.x, a.y - b.y),
    };
  };
  const dropTimer = (): void => {
    if (gesture?.kind === "none") win.clearTimeout(gesture.timer);
  };

  const down = (event: PointerEvent): void => {
    if (!inView() || event.button > 0) return;
    view.setPointerCapture(event.pointerId);
    const at = { x: event.clientX, y: event.clientY };
    fingers.set(event.pointerId, at);
    dispatch(A.walkStopped());
    dispatch(A.cardShown(false));
    view.classList.add("held");
    dropTimer();
    if (fingers.size === 2) {
      ring.hidden = true;
      dispatch(A.rose(0));
      gesture = { kind: "two", ...pair() };
    } else if (fingers.size === 1) {
      const timer = win.setTimeout(() => {
        if (gesture?.kind !== "none" || !hasLine()) return;
        gesture = { kind: "lift", startY: at.y };
        ring.style.left = `${String(at.x)}px`;
        ring.style.top = `${String(at.y)}px`;
        ring.hidden = false;
      }, HOLD_MS);
      gesture = { kind: "none", ...at, timer };
    } else {
      if (gesture?.kind === "two") dispatch(A.steppedAside(0));
      gesture = { kind: "over" };
    }
    onChange();
  };

  const move = (event: PointerEvent): void => {
    if (!fingers.has(event.pointerId) || gesture === null) return;
    const at = { x: event.clientX, y: event.clientY };
    fingers.set(event.pointerId, at);
    if (gesture.kind === "two") {
      const now = pair();
      // Two fingers apart come nearer, both sideways step aside.
      go(((now.apart - gesture.apart) * SCREEN_M) / height());
      const { side } = store.getState().aside;
      dispatch(A.steppedAside(side - (now.x - gesture.x) * 0.006));
      gesture = { kind: "two", ...now };
      return;
    }
    if (gesture.kind === "lift") {
      dispatch(A.rose((gesture.startY - at.y) / (0.3 * height())));
      return;
    }
    if (gesture.kind === "over") return;
    const [dx, dy] = [at.x - gesture.x, at.y - gesture.y];
    if (gesture.kind === "none") {
      if (Math.hypot(dx, dy) < STILL_PX) return;
      dropTimer();
      // From outside there is no way to walk: every drag turns it.
      const walks = hasLine() && Math.abs(dy) > Math.abs(dx);
      gesture = { kind: walks ? "walk" : "look", x: gesture.x, y: gesture.y };
    }
    if (gesture.kind === "walk") go((-dy * SCREEN_M) / height());
    else look(dx, dy);
    gesture = { ...gesture, ...at };
  };

  const letGo = (event: PointerEvent): void => {
    if (!fingers.delete(event.pointerId)) return;
    dropTimer();
    ring.hidden = true;
    if (gesture?.kind === "lift") dispatch(A.rose(0));
    if (gesture?.kind === "two") dispatch(A.steppedAside(0));
    gesture = fingers.size === 0 ? null : { kind: "over" };
    if (fingers.size === 0) view.classList.remove("held");
    onChange();
  };

  view.addEventListener("pointerdown", down, { signal });
  view.addEventListener("pointermove", move, { signal });
  view.addEventListener("pointerup", letGo, { signal });
  view.addEventListener("pointercancel", letGo, { signal });
  view.addEventListener("contextmenu", (e) => e.preventDefault(), { signal });

  /* ----- the page itself never moves ----- */

  /** Over what scrolls or is typed into, the browser's own way stays. */
  const isCard = (event: Event): boolean =>
    event.target instanceof Element && event.target.closest("#card") !== null;
  const still = { signal, passive: false };
  for (const name of ["gesturestart", "gesturechange", "touchmove"]) {
    win.addEventListener(
      name,
      (event) => {
        if (isOpen() && !isCard(event)) event.preventDefault();
      },
      still,
    );
  }
  win.addEventListener(
    "wheel",
    (event) => {
      if (!inView() || isCard(event)) return;
      event.preventDefault();
      // By lines in some browsers, by pixels in others.
      const by = event.deltaMode === 1 ? 33 : 1;
      if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) {
        dispatch(A.turnedBy({ yaw: -event.deltaX * by * 0.002, pitch: 0 }));
        return;
      }
      // A pinch on a trackpad arrives as a wheel with ctrl. From outside a
      // turn of the wheel towards the screen comes nearer, as on a map.
      const nearer = event.ctrlKey ? -0.03 : hasLine() ? 0.01 : -0.01;
      go(event.deltaY * by * nearer);
    },
    still,
  );

  /* ----- the line ----- */

  const metreAt = (x: number): number => {
    const { fromM, lengthM } = scaleOf(store.getState());
    const box = track.getBoundingClientRect();
    const share = (x - box.left) / Math.max(1, box.width);
    return fromM + Math.min(1, Math.max(0, share)) * lengthM;
  };
  const goTo = (atM: number): void => {
    dispatch(A.wentTo({ atM, leaps: calm() }));
  };

  line.addEventListener(
    "pointerdown",
    (event) => {
      if (!inView() || event.button > 0) return;
      line.setPointerCapture(event.pointerId);
      dispatch(A.walkStopped());
      dispatch(A.cardShown(false));
      scrub = {
        x: event.clientX,
        y: event.clientY,
        moved: false,
        beyond: false,
      };
      onChange();
    },
    { signal },
  );
  line.addEventListener(
    "pointermove",
    (event) => {
      if (scrub === null) return;
      const { clientX: x, clientY: y } = event;
      if (!scrub.moved && Math.hypot(x - scrub.x, y - scrub.y) < 6) return;
      scrub.moved = true;
      if (!hasLine()) return;
      const atM = metreAt(x);
      dispatch(A.draggedTo(atM));
      // Let go beyond the piece it leaps there.
      scrub.beyond = Math.abs(store.getState().atM - atM) > 1;
      // The dot pulled up off its line rises over the walk.
      dispatch(A.rose((scrub.y - y - 50) / (0.3 * win.innerHeight)));
    },
    { signal },
  );
  for (const name of ["pointerup", "pointercancel"] as const) {
    line.addEventListener(
      name,
      (event) => {
        if (scrub === null) return;
        const { moved, beyond } = scrub;
        scrub = null;
        dispatch(A.rose(0));
        if (name === "pointerup" && (!moved || beyond || !hasLine())) {
          goTo(metreAt(event.clientX));
        }
        onChange();
      },
      { signal },
    );
  }
  line.addEventListener(
    "keydown",
    (event) => {
      if (!inView()) return;
      const s = store.getState();
      const { atM } = s;
      // Without a line each stretch is one place, its middle, and every key
      // goes from one to the next.
      const places = hasLine()
        ? stretchStarts(s)
        : runsOf(s).map((x) => x.fromM);
      const near = hasLine() ? 0.5 : 0;
      const next = places.find((m) => m > atM) ?? Infinity;
      const last = places.filter((m) => m < atM - near).at(-1) ?? -Infinity;
      const [on, back] = hasLine() ? [atM + 1, atM - 1] : [next, last];
      const to = new Map([
        ["ArrowRight", on],
        ["ArrowUp", on],
        ["ArrowLeft", back],
        ["ArrowDown", back],
        ["Home", -Infinity],
        ["End", Infinity],
        ["PageUp", next],
        ["PageDown", last],
      ]).get(event.key);
      if (to === undefined) return;
      event.preventDefault();
      event.stopPropagation();
      goTo(Math.min(1e9, Math.max(-1e9, to)));
    },
    { signal },
  );

  /* ----- keys ----- */

  win.addEventListener(
    "keydown",
    (event) => {
      if (!inView() || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === "Escape") {
        dispatch(A.cameBack());
        return;
      }
      if (isCard(event)) return;
      if (event.key === " " && event.target === win.document.body) {
        event.preventDefault();
        dispatch(
          goesByItself(store.getState())
            ? A.walkStopped()
            : A.mainActionTaken(),
        );
        return;
      }
      const what = heldBy(event);
      if (what === undefined) return;
      event.preventDefault();
      dispatch(A.walkStopped());
      if (what === "up") dispatch(A.rose(1));
      held.add(what);
      onChange();
    },
    { signal },
  );
  const release = (what: Held): void => {
    if (!held.delete(what)) return;
    if (what === "up") dispatch(A.rose(0));
    if (what === "step-left" || what === "step-right") {
      dispatch(A.steppedAside(0));
    }
  };
  win.addEventListener(
    "keyup",
    (event) => {
      const what = heldBy(event);
      if (what !== undefined) release(what);
      onChange();
    },
    { signal },
  );
  win.addEventListener("blur", () => [...held].forEach(release), { signal });

  return {
    tick: (dt) => {
      if (held.has("forward")) go(1.6 * dt);
      if (held.has("back")) go(-1.6 * dt);
      const turn = Number(held.has("left")) - Number(held.has("right"));
      if (turn !== 0) dispatch(A.turnedBy({ yaw: turn * 1.1 * dt, pitch: 0 }));
      const step =
        Number(held.has("step-right")) - Number(held.has("step-left"));
      if (step !== 0) dispatch(A.steppedAside(step * SIDE_STEP_M));
    },
    busy: () => fingers.size > 0 || held.size > 0 || scrub !== null,
    dragged: () => scrub !== null,
    dispose: () => {
      dropTimer();
      off.abort();
    },
  };
}
