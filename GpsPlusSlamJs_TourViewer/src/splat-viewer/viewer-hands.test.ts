// @vitest-environment jsdom
/**
 * Why these tests matter: the walk has no buttons for moving, so a swipe that
 * goes the wrong way, or walks and turns at once, leaves a person without any
 * means to use the page.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  viewerStore,
  walkStretch,
} from "../test-support/splat-viewer-fixtures.js";
import { attachHands, type Hands } from "./viewer-hands.js";
import { viewerActions } from "./viewer-slice.js";

let hands: Hands | null = null;

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  hands?.dispose();
  hands = null;
  document.body.textContent = "";
  vi.useRealTimers();
});

function setup(options: Parameters<typeof viewerStore>[0] = {}) {
  const box = (): HTMLElement => {
    const el = document.createElement("div");
    document.body.append(el);
    // jsdom has no layout and no pointer capture.
    el.setPointerCapture = () => undefined;
    Object.defineProperty(el, "clientHeight", { value: 900 });
    el.getBoundingClientRect = () => new DOMRect(0, 0, 900, 40);
    return el;
  };
  const [view, line, track, ring] = [box(), box(), box(), box()];
  ring.hidden = true;
  const store = viewerStore(options);
  hands = attachHands({
    ...{ view, line, track, ring, store },
    win: window,
    calm: () => false,
    onChange: () => undefined,
  });
  const point =
    (el: HTMLElement) =>
    (type: string, x: number, y: number, pointerId = 1): void => {
      el.dispatchEvent(
        new PointerEvent(`pointer${type}`, {
          clientX: x,
          clientY: y,
          pointerId,
          bubbles: true,
        }),
      );
    };
  const key = (type: "keydown" | "keyup", name: string, el: Element = view) =>
    el.dispatchEvent(new KeyboardEvent(type, { key: name, bubbles: true }));
  return {
    ...{ store, view, line, ring, key },
    on: point(view),
    onLine: point(line),
    state: () => store.getState(),
  };
}

describe("one finger on the picture", () => {
  it("walks on when drawn up, and only that", () => {
    const { on, state } = setup();
    on("down", 200, 800);
    on("move", 205, 700);
    // Bent sideways later it still walks: one movement, one thing.
    on("move", 400, 600);
    on("up", 400, 600);
    expect(state().atM).toBeCloseTo(2, 6);
    expect(state().aside.yaw).toBe(0);
  });

  // Why: the picture follows the finger: dragged to the right it shows what
  // was on the left.
  it("looks to the left when drawn to the right", () => {
    const { on, state } = setup();
    on("down", 200, 500);
    on("move", 300, 510);
    expect(state().aside.yaw).toBeGreaterThan(0);
    expect(state().atM).toBe(0);
  });

  it("does nothing while it only trembles", () => {
    const { on, state } = setup();
    on("down", 200, 500);
    on("move", 204, 503);
    on("up", 204, 503);
    expect(state()).toMatchObject({ atM: 0, aside: { yaw: 0, pitch: 0 } });
  });

  it("rises when held still and then drawn up, and comes back down", () => {
    const { on, ring, state } = setup();
    on("down", 200, 800);
    vi.advanceTimersByTime(400);
    expect(ring.hidden).toBe(false);
    on("move", 200, 400);
    expect(state().lift).toBe(1);
    on("up", 200, 400);
    expect(state().lift).toBe(0);
    expect(ring.hidden).toBe(true);
    expect(state().atM).toBe(0);
  });

  it("stops a walk that goes by itself", () => {
    const { on, store, state } = setup();
    store.dispatch({ type: "splatViewer/walkStarted" });
    expect(state().walking).toBe(true);
    on("down", 200, 800);
    expect(state().walking).toBe(false);
  });
});

describe("two fingers", () => {
  it("walk on when spread, step aside when drawn sideways, and spring back", () => {
    const { on, state } = setup();
    on("down", 400, 400, 1);
    on("down", 500, 400, 2);
    on("move", 600, 400, 2);
    expect(state().atM).toBeGreaterThan(0.5);
    on("move", 480, 400, 2);
    on("move", 280, 400, 1);
    // Both to the left: the person steps to the right.
    expect(state().aside.side).toBeGreaterThan(0);
    on("up", 280, 400, 1);
    expect(state().aside.side).toBe(0);
    // The finger left over starts nothing.
    const { atM } = state();
    on("move", 480, 100, 2);
    expect(state().atM).toBe(atM);
  });
});

// Why: a hand laid on the picture is often three fingers. The view must not
// stay a step aside once they are lifted, with nothing that says why.
it("springs back from a step aside when a third finger comes down", () => {
  const { on, state } = setup();
  on("down", 400, 400, 1);
  on("down", 500, 400, 2);
  on("move", 300, 400, 2);
  expect(state().aside.side).toBeGreaterThan(0);
  on("down", 450, 500, 3);
  expect(state().aside.side).toBe(0);
  for (const id of [1, 2, 3]) on("up", 400, 400, id);
  expect(state().aside.side).toBe(0);
});

describe("the line", () => {
  it("goes where it is tapped", () => {
    const { onLine, state } = setup();
    onLine("down", 600, 10);
    onLine("up", 600, 10);
    expect(state().leap?.toM).toBeCloseTo(60, 6);
  });

  it("lets the dot be dragged, and leaps when it is let go past the piece", () => {
    const { onLine, state } = setup({
      pieces: [
        { fromM: 0, toM: 20 },
        { fromM: 40, toM: 90 },
      ],
    });
    onLine("down", 0, 10);
    onLine("move", 150, 10);
    expect(state().atM).toBeCloseTo(15, 6);
    expect(hands?.dragged()).toBe(true);
    onLine("move", 700, 10);
    expect(state().atM).toBe(20);
    onLine("up", 700, 10);
    expect(state().leap?.toM).toBeCloseTo(70, 6);
  });

  it("rises when the dot is drawn up off it", () => {
    const { onLine, state } = setup();
    onLine("down", 100, 700);
    onLine("move", 100, 300);
    expect(state().lift).toBe(1);
    onLine("up", 100, 300);
    expect(state().lift).toBe(0);
  });

  it("goes a metre, a stretch or to the end by its keys", () => {
    const { line, key, state } = setup();
    key("keydown", "ArrowRight", line);
    expect(state().atM).toBe(1);
    key("keydown", "PageUp", line);
    expect(state().leap?.toM).toBe(30);
  });

  // A target nobody can stand at snaps back to where the person is, and the
  // key then does nothing however often it is pressed.
  it("goes past what cannot be shown by page up", () => {
    const { line, key, state } = setup({
      stretches: [
        walkStretch(1),
        walkStretch(2, { splat: null }),
        walkStretch(3),
      ],
      startAt: 10,
    });
    key("keydown", "PageUp", line);
    expect(state().leap?.toM).toBe(60);
  });

  it("goes by page up to the first walked metre of a stretch that begins in a gap", () => {
    const { line, key, state } = setup({
      pieces: [
        { fromM: 0, toM: 28 },
        { fromM: 40, toM: 90 },
      ],
      startAt: 28,
    });
    key("keydown", "PageUp", line);
    expect(state().leap?.toM).toBe(40);
  });

  // The browser's own menu may take the "up" of a right click, and the line
  // would then follow the mouse with no button held.
  it("takes no other button than the first", () => {
    const { line, state } = setup();
    const press = (button: number): void => {
      line.dispatchEvent(
        new PointerEvent("pointerdown", { clientX: 600, button, pointerId: 1 }),
      );
    };
    press(2);
    expect(hands?.dragged()).toBe(false);
    expect(hands?.busy()).toBe(false);
    line.dispatchEvent(
      new PointerEvent("pointerup", { clientX: 600, button: 2, pointerId: 1 }),
    );
    expect(state().leap).toBeNull();
    press(0);
    expect(hands?.busy()).toBe(true);
  });
});

describe("keys and the wheel", () => {
  it("walk, turn and step aside while they are held", () => {
    const { key, state } = setup();
    key("keydown", "w");
    key("keydown", "D");
    hands?.tick(0.5);
    expect(state().atM).toBeCloseTo(0.8, 6);
    expect(state().aside.side).toBeCloseTo(0.7, 6);
    key("keyup", "w");
    key("keyup", "D");
    expect(state().aside.side).toBe(0);
    key("keydown", "ArrowLeft");
    hands?.tick(0.5);
    expect(state().aside.yaw).toBeGreaterThan(0);
    window.dispatchEvent(new Event("blur"));
    expect(hands?.busy()).toBe(false);
  });

  it("come back from everything with Escape, and walk with space", () => {
    const { key, state } = setup();
    key("keydown", "u");
    expect(state().lift).toBe(1);
    key("keydown", "Escape");
    expect(state().lift).toBe(0);
    key("keydown", " ", document.body);
    expect(state().walking).toBe(true);
    key("keydown", " ", document.body);
    expect(state().walking).toBe(false);
  });

  // Why: with reduced motion the walk is one leap after another, and a stop
  // mostly falls into one of them.
  it("stop a walk by itself with space during a leap too", () => {
    const { key, store, state } = setup();
    store.dispatch(viewerActions.walkStarted());
    store.dispatch(viewerActions.steppedOn(5));
    key("keydown", " ", document.body);
    store.dispatch(viewerActions.leapCovered());
    store.dispatch(viewerActions.leapEnded());
    expect(state()).toMatchObject({ atM: 5, walking: false });
  });

  it("scrolls along the walk, and never the page", () => {
    const { view, state } = setup();
    const wheel = new WheelEvent("wheel", {
      deltaY: 100,
      cancelable: true,
      bubbles: true,
    });
    view.dispatchEvent(wheel);
    expect(state().atM).toBeCloseTo(1, 6);
    expect(wheel.defaultPrevented).toBe(true);
  });
});

describe("a file without a line", () => {
  it("is turned by a drag in any direction, and never walked", () => {
    const { on, state } = setup({ pieces: null });
    on("down", 200, 800);
    on("move", 210, 700);
    expect(state().atM).toBe(15);
    expect(state().aside.pitch).toBeGreaterThan(0);
    vi.advanceTimersByTime(400);
    expect(state().lift).toBe(0);
  });

  // Why: only from the middle of a stretch is it looked at. A step of so many
  // metres skips short stretches and never leaves a long one.
  it("goes from one stretch to the next by the line's keys, whatever their lengths", () => {
    const lengths = [4, 3, 200, 0, 90];
    let end = 0;
    const stretches = lengths.map((l, i) => {
      const fromM = end;
      end += l;
      // The second cannot be shown: it is passed over.
      const splat = i === 1 ? { splat: null } : {};
      return walkStretch(i + 1, { fromM, toM: end, ...splat });
    });
    const { line, key, store, state } = setup({ pieces: null, stretches });
    const press = (name: string): number => {
      key("keydown", name, line);
      store.dispatch(viewerActions.leapCovered());
      store.dispatch(viewerActions.leapEnded());
      return state().atM;
    };
    for (const [on, back] of [
      ["ArrowRight", "ArrowLeft"],
      ["ArrowUp", "ArrowDown"],
      ["PageUp", "PageDown"],
    ] as const) {
      expect(state().atM).toBe(2);
      expect([on, on, on, on].map(press)).toEqual([107, 207, 252, 252]);
      expect([back, back, back, back].map(press)).toEqual([207, 107, 2, 2]);
    }
    expect(press("End")).toBe(252);
    expect(press("Home")).toBe(2);
  });

  it("comes nearer with the wheel, and goes to the stretch that is tapped", () => {
    const { view, onLine, state } = setup({ pieces: null });
    view.dispatchEvent(
      new WheelEvent("wheel", { deltaY: -300, bubbles: true }),
    );
    expect(state().near).toBeGreaterThan(1);
    onLine("down", 440, 10);
    onLine("up", 440, 10);
    expect(state().leap?.toM).toBe(45);
  });
});
