// @vitest-environment jsdom
/**
 * Why these tests matter: the 3D view's edits reach the tour only through
 * this input, and the store's rule for the view is strict - a gesture's
 * start, its end and its one edit, nothing in between (a dispatch per
 * frame would flood the history, the autosave and every subscriber). A
 * second finger during a drag must cancel it and leave the document as it
 * was; each key must do what the design says, and the keys the shell or
 * the page answer (T, F, Home, Esc, Ctrl+Z) must be left to them. A click
 * selects what is under the pointer, a press that moved is the camera's.
 */
import type { UnknownAction } from "@reduxjs/toolkit";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { QrGeoPose } from "gps-plus-slam-app-framework/ar/qr/qr-gps-vote";

import { editorViewActions, STATION_LOCKED } from "../editor/editor-view.js";
import { createTourViewerStore } from "../tour-viewer-session.js";
import {
  INPUT,
  TWO_FINGER_CANCEL,
  createSceneInput,
  type InputScene,
} from "./editor3d-input.js";
import type { PlaceEdit } from "../placement/place-edits.js";
import type { PlaceRef } from "../placement/placeables.js";
import { STATION_PLACEMENT } from "../placement/placement-rows.js";
import type { GizmoHandle, ScreenPoint } from "./gizmo-maths.js";
import { GLOBE_GESTURES, routeGlobeInput } from "./globe-gestures.js";
import { LONG_PRESS } from "../editor/long-press.js";
import { liftedGeo, nudgedGeo, turnedGeo } from "./pose-edits.js";
import type { TourWorld as GestureWorld } from "./test-support/tour-gestures.js";
import {
  geoPoseSpace,
  inputPageOf,
  type TourInputPage,
  type TourTarget as GestureTarget,
} from "./tour-gesture.js";

// The geodesy is licence-gated; the store activates it (as the page does).
beforeAll(() => {
  createTourViewerStore();
});

// It turns although a pin's label faces the camera: these tests are of
// the input's key and pointer handling, which a turning item (a lectern)
// shares; what does not turn is the gesture's (`gesture.test.ts`).
const PIN: GestureTarget = {
  ref: { kind: "block", id: "pin" },
  pose: { lat: 48.1, lon: 11.5, alt: 520, headingDeg: 0 },
  turns: true,
  lifts: true,
  extent: null,
  locked: false,
  centre: { x: 0, y: 0, z: 0 },
};
const PIN_REF = { kind: "block", id: "pin" } as const;

/** A pixel is a metre (x east, the screen's y south); flat ground at
 *  518.5 m. */
const WORLD: GestureWorld = {
  groundUnder: (p) => ({ at: { x: p.x, y: 0, z: p.y } }),
  planeUnder: (p, y) => ({ x: p.x, y, z: p.y }),
  placeOf: (at) => ({
    lat: PIN.pose.lat - at.z / 111_000,
    lon: PIN.pose.lon + at.x / 74_000,
  }),
  groundAt: () => 518.5,
};

function setup(
  options: {
    selected?: string | null;
    handle?: GizmoHandle | null;
    pick?: string | null;
    /** What `objectAt` finds (an object drawn under the pointer). */
    object?: string | null;
    keysFree?: boolean;
    world?: GestureWorld;
    clickPx?: number;
    /** Whether a change may start (default: yes). */
    mayEdit?: () => boolean;
    /** More targets by selection (the pin is always one). */
    targets?: Readonly<Record<string, GestureTarget>>;
  } = {},
) {
  const log: string[] = [];
  const dispatched: UnknownAction[] = [];
  const commits: PlaceEdit[] = [];
  let selected = options.selected === undefined ? "pin" : options.selected;
  const world = options.world ?? WORLD;
  const scene: InputScene<QrGeoPose, PlaceRef> = {
    target: (id) => (id === "pin" ? PIN : (options.targets?.[id] ?? null)),
    handleAt: vi.fn(() => options.handle ?? null),
    pickAt: () => options.pick ?? null,
    objectAt: () => options.object ?? null,
    world,
    space: geoPoseSpace(world),
    preview: vi.fn((_t, p) => {
      log.push(p === null ? "preview:clear" : "preview");
    }),
    hover: vi.fn(),
    lockCamera: vi.fn((on: boolean) => {
      log.push(`lock:${String(on)}`);
    }),
    frame: vi.fn(),
  };
  const page: TourInputPage = {
    dispatch: (action) => {
      dispatched.push(action);
      log.push(`dispatch:${action.type.split("/")[1] ?? action.type}`);
    },
    selected: () => selected,
    select: vi.fn((id: string | null) => {
      selected = id;
    }),
    mayEdit: options.mayEdit ?? (() => true),
    commit: (edit) => {
      commits.push(edit);
      log.push("commit");
      return true;
    },
    remove: vi.fn(),
    duplicate: vi.fn(),
    say: vi.fn(),
    groundMenu: vi.fn(),
    objectMenu: vi.fn(),
    keysFree: () => options.keysFree ?? true,
  };
  // The view's box holds the canvas and a dock over it, as on the page.
  const box = document.createElement("div");
  const element = document.createElement("canvas");
  const dock = document.createElement("aside");
  box.append(element, dock);
  document.body.append(box);
  const input = createSceneInput({
    element: box,
    surface: element,
    scene,
    page: inputPageOf(page, world),
    ...(options.clickPx === undefined ? {} : { clickPx: options.clickPx }),
  });
  return {
    input,
    scene,
    page,
    element,
    dock,
    log,
    dispatched,
    commits,
    setSelected: (id: string | null) => {
      selected = id;
    },
  };
}

let nextTime = 1000;
function pointer(
  type: string,
  at: ScreenPoint,
  over: {
    id?: number;
    touch?: boolean;
    shift?: boolean;
    buttons?: number;
    button?: number;
  } = {},
): PointerEvent {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: at.x,
    clientY: at.y,
    button: over.button ?? 0,
    buttons: over.buttons ?? 0,
    shiftKey: over.shift ?? false,
  });
  Object.defineProperty(event, "pointerId", { value: over.id ?? 1 });
  Object.defineProperty(event, "pointerType", {
    value: over.touch === true ? "touch" : "mouse",
  });
  nextTime += 50;
  Object.defineProperty(event, "timeStamp", { value: nextTime });
  return event as PointerEvent;
}

function key(
  type: "keydown" | "keyup",
  code: string,
  mods: { shift?: boolean; alt?: boolean; ctrl?: boolean } = {},
) {
  const event = new KeyboardEvent(type, {
    code,
    key: code.replace(/^Key/, "").toLowerCase(),
    shiftKey: mods.shift ?? false,
    altKey: mods.alt ?? false,
    ctrlKey: mods.ctrl ?? false,
    cancelable: true,
  });
  window.dispatchEvent(event);
  return event;
}

/** One press and release of a key (a tap). */
function tap(code: string, mods: { shift?: boolean; alt?: boolean } = {}) {
  const down = key("keydown", code, mods);
  key("keyup", code, mods);
  return down;
}

describe("a drag of the gizmo", () => {
  it("dispatches its start and its end, and writes one edit - nothing during its frames", () => {
    const t = setup({ handle: "move" });
    t.element.dispatchEvent(pointer("pointerdown", { x: 0, y: 0 }));
    expect(t.dispatched).toEqual([
      editorViewActions.gestureStarted({ id: "pin", handle: "move" }),
    ]);
    for (let i = 1; i <= 20; i++) {
      window.dispatchEvent(
        pointer("pointermove", { x: i, y: -i }, { buttons: 1 }),
      );
      t.input.frame();
    }
    expect(t.dispatched).toHaveLength(1);
    expect(t.commits).toHaveLength(0);
    window.dispatchEvent(pointer("pointerup", { x: 20, y: -20 }));
    expect(t.dispatched[1]).toEqual(editorViewActions.gestureEnded());
    expect(t.commits).toHaveLength(1);
    expect(t.commits[0]?.kind).toBe("pose");
    // The store first, then the edit, then the preview dropped (the tour
    // carries the edit by then: no frame shows the old pose).
    expect(t.log.slice(-4)).toEqual([
      "dispatch:gestureEnded",
      "commit",
      "preview:clear",
      "lock:false",
    ]);
    // The camera was locked from the press on.
    expect(t.log[0]).toBe("lock:true");
    t.input.dispose();
  });

  it("is cancelled by a second finger, writing nothing and saying so", () => {
    const t = setup({ handle: "move" });
    t.element.dispatchEvent(
      pointer("pointerdown", { x: 0, y: 0 }, { touch: true, id: 1 }),
    );
    window.dispatchEvent(
      pointer("pointermove", { x: 30, y: 0 }, { touch: true, id: 1 }),
    );
    t.element.dispatchEvent(
      pointer("pointerdown", { x: 100, y: 0 }, { touch: true, id: 2 }),
    );
    expect(t.dispatched.at(-1)).toEqual(editorViewActions.gestureEnded());
    expect(t.commits).toHaveLength(0);
    expect(t.page.say).toHaveBeenCalledWith(TWO_FINGER_CANCEL);
    expect(t.log).toContain("preview:clear");
    // The fingers are the camera's controls' now, and edit nothing: both
    // up together, a few pixels per event, one finger at a time (as a
    // touch screen reports them).
    for (let y = -5; y >= -40; y -= 5) {
      window.dispatchEvent(
        pointer("pointermove", { x: 30, y }, { touch: true, id: 1 }),
      );
      window.dispatchEvent(
        pointer("pointermove", { x: 100, y }, { touch: true, id: 2 }),
      );
    }
    expect(t.commits).toHaveLength(0);
    expect(t.dispatched).toHaveLength(2);
    // Lifting one finger is no click and starts nothing; the camera stays
    // locked until the last finger is up.
    window.dispatchEvent(
      pointer("pointerup", { x: 100, y: -40 }, { touch: true, id: 2 }),
    );
    window.dispatchEvent(
      pointer("pointermove", { x: 60, y: -40 }, { touch: true, id: 1 }),
    );
    expect(t.log.at(-1)).not.toBe("lock:false");
    window.dispatchEvent(
      pointer("pointerup", { x: 60, y: -40 }, { touch: true, id: 1 }),
    );
    expect(t.log.at(-1)).toBe("lock:false");
    expect(t.commits).toHaveLength(0);
    expect(t.page.select).not.toHaveBeenCalled();
    expect(t.dispatched).toHaveLength(2);
    t.input.dispose();
  });

  it("is cancelled when the selection changes under it (Esc, the tree)", () => {
    const t = setup({ handle: "turn" });
    t.element.dispatchEvent(pointer("pointerdown", { x: 0, y: -10 }));
    window.dispatchEvent(
      pointer("pointermove", { x: 10, y: 0 }, { buttons: 1 }),
    );
    t.setSelected(null);
    t.input.frame();
    expect(t.dispatched.at(-1)).toEqual(editorViewActions.gestureEnded());
    window.dispatchEvent(pointer("pointerup", { x: 10, y: 0 }));
    expect(t.commits).toHaveLength(0);
    t.input.dispose();
  });

  it("starts only on a handle of the selection; elsewhere the press is the camera's", () => {
    const none = setup({ handle: null });
    none.element.dispatchEvent(pointer("pointerdown", { x: 0, y: 0 }));
    expect(none.dispatched).toHaveLength(0);
    expect(none.log).not.toContain("lock:true");
    none.input.dispose();
    // A code has no handles.
    const code = setup({ handle: "move", selected: "c1" });
    code.element.dispatchEvent(pointer("pointerdown", { x: 0, y: 0 }));
    expect(code.dispatched).toHaveLength(0);
    code.input.dispose();
  });
});

// Why: while the page's question about an earlier draft is open, nothing may
// be changed. A drag or a held key refused only at its end would let the
// person move an item and then put it back in front of them.
describe("while the page lets no change start", () => {
  it("a press on a handle starts no drag and leaves nothing behind", () => {
    let may = false;
    const mayEdit = vi.fn(() => may);
    const t = setup({ handle: "move", pick: "other", mayEdit });
    const down = pointer("pointerdown", { x: 0, y: 0 });
    t.element.dispatchEvent(down);
    expect(mayEdit).toHaveBeenCalledTimes(1);
    expect(down.defaultPrevented).toBe(true);
    // The page's question lies over the scene: the release may miss it.
    window.dispatchEvent(
      pointer("pointermove", { x: 9, y: 0 }, { buttons: 1 }),
    );
    window.dispatchEvent(pointer("pointerup", { x: 9, y: 0 }));
    expect(t.dispatched).toEqual([]);
    expect(t.commits).toEqual([]);
    expect(t.log).toEqual([]);
    expect(t.page.select).not.toHaveBeenCalled();
    // Answered, the next press is a drag like any other.
    may = true;
    t.element.dispatchEvent(pointer("pointerdown", { x: 0, y: 0 }));
    expect(t.dispatched).toEqual([
      editorViewActions.gestureStarted({ id: "pin", handle: "move" }),
    ]);
    window.dispatchEvent(pointer("pointerup", { x: 0, y: 0 }));
    t.input.dispose();
  });

  it("a finger on a handle, its release lost, does not count as a second finger later", () => {
    let may = false;
    const t = setup({ handle: "move", mayEdit: () => may });
    const touch = (id: number) => ({ touch: true, id });
    t.element.dispatchEvent(pointer("pointerdown", { x: 0, y: 0 }, touch(1)));
    may = true;
    t.element.dispatchEvent(pointer("pointerdown", { x: 0, y: 0 }, touch(2)));
    expect(t.dispatched).toEqual([
      editorViewActions.gestureStarted({ id: "pin", handle: "move" }),
    ]);
    t.input.dispose();
  });

  it("an arrow, a turn and a lift preview nothing and write nothing", () => {
    const mayEdit = vi.fn(() => false);
    const t = setup({ mayEdit });
    for (const code of ["ArrowRight", "KeyQ", "PageUp"]) tap(code);
    expect(mayEdit).toHaveBeenCalledTimes(3);
    expect(t.log).toEqual([]);
    expect(t.commits).toEqual([]);
    t.input.dispose();
  });

  it("a press beside the handles and a look at another item ask nothing", () => {
    const mayEdit = vi.fn(() => false);
    const t = setup({ handle: null, pick: "other", mayEdit });
    t.element.dispatchEvent(pointer("pointerdown", { x: 0, y: 0 }));
    window.dispatchEvent(pointer("pointerup", { x: 0, y: 0 }));
    expect(mayEdit).not.toHaveBeenCalled();
    expect(t.page.select).toHaveBeenCalledWith("other");
    t.input.dispose();
  });
});

// Why: a folder's items are its grips, so a press on one starts the
// folder's drag at once - yet a click on one (no travel) must pick that
// item alone, as the chosen design has it ("moves alone"), and a jitter
// under the click distance must not write a nudge of the whole folder.
describe("a press on a folder's item", () => {
  const FOLDER: GestureTarget = {
    ...PIN,
    ref: { kind: "folder", id: "f" },
    members: ["a", "b"],
  };
  const folder = (pick: string | null) =>
    setup({
      selected: "folder:f",
      handle: "move",
      pick,
      targets: { "folder:f": FOLDER },
    });

  it("selects that item on a click, and writes nothing", () => {
    for (const touch of [false, true]) {
      const t = folder("a");
      t.element.dispatchEvent(
        pointer("pointerdown", { x: 5, y: 5 }, { touch }),
      );
      window.dispatchEvent(
        pointer("pointermove", { x: 7, y: 5 }, { buttons: 1, touch }),
      );
      window.dispatchEvent(pointer("pointerup", { x: 7, y: 5 }, { touch }));
      expect(t.commits).toEqual([]);
      expect(t.page.select).toHaveBeenLastCalledWith("a");
      // The drag was started and ended: the store saw both, nothing else.
      expect(t.log.filter((l) => l.startsWith("dispatch:"))).toEqual([
        "dispatch:gestureStarted",
        "dispatch:gestureEnded",
      ]);
      t.input.dispose();
    }
  });

  it("moves the folder on a drag, and selects nothing", () => {
    const t = folder("a");
    t.element.dispatchEvent(pointer("pointerdown", { x: 5, y: 5 }));
    window.dispatchEvent(
      pointer("pointermove", { x: 40, y: 5 }, { buttons: 1 }),
    );
    window.dispatchEvent(pointer("pointerup", { x: 40, y: 5 }));
    expect(t.commits).toHaveLength(1);
    expect(t.commits[0]?.ref).toEqual({ kind: "folder", id: "f" });
    expect(t.page.select).not.toHaveBeenCalled();
    t.input.dispose();
  });

  it("keeps the folder selected on a click of its disc over no item, or over what is not its own", () => {
    for (const pick of [null, "station:s", "other"]) {
      const t = folder(pick);
      t.element.dispatchEvent(pointer("pointerdown", { x: 5, y: 5 }));
      window.dispatchEvent(pointer("pointerup", { x: 5, y: 5 }));
      expect(t.commits).toEqual([]);
      expect(t.page.select).not.toHaveBeenCalled();
      t.input.dispose();
    }
  });
});

describe("a click", () => {
  it("selects what is under the pointer, or nothing; a press that moved selects nothing", () => {
    const t = setup({ pick: "station:a" });
    t.element.dispatchEvent(pointer("pointerdown", { x: 5, y: 5 }));
    window.dispatchEvent(pointer("pointerup", { x: 6, y: 5 }));
    expect(t.page.select).toHaveBeenLastCalledWith("station:a");
    const empty = setup({ pick: null });
    empty.element.dispatchEvent(pointer("pointerdown", { x: 5, y: 5 }));
    window.dispatchEvent(pointer("pointerup", { x: 5, y: 5 }));
    expect(empty.page.select).toHaveBeenLastCalledWith(null);
    const orbit = setup({ pick: "station:a" });
    orbit.element.dispatchEvent(pointer("pointerdown", { x: 5, y: 5 }));
    window.dispatchEvent(
      pointer(
        "pointermove",
        { x: 5 + INPUT.clickPx + 1, y: 5 },
        { buttons: 1 },
      ),
    );
    window.dispatchEvent(pointer("pointerup", { x: 9, y: 5 }));
    expect(orbit.page.select).not.toHaveBeenCalled();
    for (const s of [t, empty, orbit]) s.input.dispose();
  });

  it("frames what a double tap or a double click is on", () => {
    const t = setup({ pick: "pin" });
    for (let i = 0; i < 2; i++) {
      t.element.dispatchEvent(
        pointer("pointerdown", { x: 5, y: 5 }, { touch: true }),
      );
      window.dispatchEvent(
        pointer("pointerup", { x: 5, y: 5 }, { touch: true }),
      );
    }
    expect(t.scene.frame).toHaveBeenCalledWith("pin");
    t.input.dispose();
    // A mouse's double click frames too (the dblclick after a finger's
    // double tap does not: it would frame twice, see the globe's extras).
    const m = setup({ pick: "pin" });
    m.element.dispatchEvent(
      new MouseEvent("dblclick", { bubbles: true, clientX: 5, clientY: 5 }),
    );
    expect(m.scene.frame).toHaveBeenCalledWith("pin");
    m.input.dispose();
  });
});

describe("the keys", () => {
  const ground = WORLD.groundAt;

  it("nudge 0.1 m by the arrows and 1 m with Shift, one edit per press", () => {
    const t = setup();
    tap("ArrowRight");
    tap("ArrowUp", { shift: true });
    expect(t.commits).toEqual([
      { kind: "pose", ref: PIN_REF, geo: nudgedGeo(PIN.pose, 0.1, 0, ground) },
      { kind: "pose", ref: PIN_REF, geo: nudgedGeo(PIN.pose, 0, 1, ground) },
    ]);
    t.input.dispose();
  });

  it("turn 5 degrees by Q, E and Alt+arrows, 15 with Shift", () => {
    const t = setup();
    tap("KeyE");
    tap("KeyQ", { shift: true });
    tap("ArrowLeft", { alt: true });
    expect(t.commits.map((c) => (c.kind === "pose" ? c.geo : null))).toEqual([
      turnedGeo(PIN.pose, 5),
      turnedGeo(PIN.pose, -15),
      turnedGeo(PIN.pose, -5),
    ]);
    t.input.dispose();
  });

  it("lift an item by PageUp and PageDown (1 m with Shift)", () => {
    const t = setup();
    tap("PageUp");
    tap("PageDown", { shift: true });
    expect(t.commits.map((c) => (c.kind === "pose" ? c.geo : null))).toEqual([
      liftedGeo(PIN.pose, 0.1),
      liftedGeo(PIN.pose, -1),
    ]);
    t.input.dispose();
  });

  it("make a held key one gesture: its repeats move the preview, letting go writes once", () => {
    const t = setup();
    for (let i = 0; i < 5; i++) key("keydown", "ArrowRight");
    expect(t.dispatched).toEqual([
      editorViewActions.gestureStarted({ id: "pin", handle: "key" }),
    ]);
    expect(t.commits).toHaveLength(0);
    key("keyup", "ArrowRight");
    expect(t.dispatched.at(-1)).toEqual(editorViewActions.gestureEnded());
    let want = PIN.pose;
    for (let i = 0; i < 5; i++) want = nudgedGeo(want, 0.1, 0, ground);
    expect(t.commits).toEqual([{ kind: "pose", ref: PIN_REF, geo: want }]);
    t.input.dispose();
  });

  it("delete and duplicate the selection by Del, Backspace and Ctrl+D", () => {
    const t = setup();
    tap("Delete");
    tap("Backspace");
    const ctrlD = key("keydown", "KeyD", { ctrl: true });
    expect(t.page.remove).toHaveBeenCalledTimes(2);
    expect(t.page.duplicate).toHaveBeenCalledWith("pin");
    expect(ctrlD.defaultPrevented).toBe(true);
    t.input.dispose();
    // A code is read-only in the 3D view, as on the map: no delete, no copy.
    const code = setup({ selected: "c1" });
    tap("Delete");
    key("keydown", "KeyD", { ctrl: true });
    expect(code.page.remove).not.toHaveBeenCalled();
    expect(code.page.duplicate).not.toHaveBeenCalled();
    code.input.dispose();
  });

  // Why: a plain folder selected in the tree has no target in the scene,
  // yet Del and Ctrl+D on it delete and copy it whole; the keys must reach
  // the page (and the browser's own Ctrl+D must not bookmark the page).
  it("hand Del and Ctrl+D on a folder to the page, keeping the browser's keys off", () => {
    const t = setup({ selected: "folder:yard" });
    expect(tap("Delete").defaultPrevented).toBe(true);
    expect(key("keydown", "KeyD", { ctrl: true }).defaultPrevented).toBe(true);
    expect(t.page.remove).toHaveBeenCalledWith("folder:yard");
    expect(t.page.duplicate).toHaveBeenCalledWith("folder:yard");
    t.input.dispose();
  });

  it("leave T, F, Home, Esc and Ctrl+Z to the shell and the page, and stay out of fields and dialogs", () => {
    const t = setup();
    for (const code of ["KeyT", "KeyF", "Home", "Escape"]) {
      expect(tap(code).defaultPrevented).toBe(false);
    }
    expect(key("keydown", "KeyZ", { ctrl: true }).defaultPrevented).toBe(false);
    expect(t.dispatched).toHaveLength(0);
    t.input.dispose();
    const busy = setup({ keysFree: false });
    expect(tap("ArrowRight").defaultPrevented).toBe(false);
    tap("Delete");
    expect(busy.commits).toHaveLength(0);
    expect(busy.page.remove).not.toHaveBeenCalled();
    busy.input.dispose();
  });

  it("do nothing during a drag (the design's)", () => {
    const t = setup({ handle: "move" });
    t.element.dispatchEvent(pointer("pointerdown", { x: 0, y: 0 }));
    tap("ArrowRight");
    tap("Delete");
    expect(t.page.remove).not.toHaveBeenCalled();
    expect(t.dispatched).toHaveLength(1);
    t.input.dispose();
  });
});

describe("a gesture's other ends", () => {
  // Why: an undo or a redo pressed while a gesture runs acts on the tour
  // as it was; the gesture must end unwritten, or its edit would land on
  // top of the step just taken.
  it("ends a drag or a key hold unwritten when cancelled (an undo, a redo)", () => {
    const t = setup({ handle: "move" });
    t.element.dispatchEvent(pointer("pointerdown", { x: 0, y: 0 }));
    window.dispatchEvent(
      pointer("pointermove", { x: 10, y: 0 }, { buttons: 1 }),
    );
    t.input.cancel();
    expect(t.dispatched.at(-1)).toEqual(editorViewActions.gestureEnded());
    expect(t.input.gesture()).toBeNull();
    window.dispatchEvent(pointer("pointerup", { x: 10, y: 0 }));
    key("keydown", "ArrowRight");
    t.input.cancel();
    expect(t.dispatched.at(-1)).toEqual(editorViewActions.gestureEnded());
    key("keyup", "ArrowRight");
    expect(t.commits).toHaveLength(0);
    t.input.dispose();
  });

  // Why: the browser cancels a pointer when it takes the gesture over (a
  // system swipe, a lost capture); what the drag showed was never a
  // decision, so nothing is written.
  it("cancels a drag on pointercancel, writing nothing", () => {
    const t = setup({ handle: "move" });
    t.element.dispatchEvent(pointer("pointerdown", { x: 0, y: 0 }));
    window.dispatchEvent(
      pointer("pointermove", { x: 10, y: 0 }, { buttons: 1 }),
    );
    window.dispatchEvent(pointer("pointercancel", { x: 10, y: 0 }));
    expect(t.dispatched.at(-1)).toEqual(editorViewActions.gestureEnded());
    expect(t.commits).toHaveLength(0);
    t.input.dispose();
  });

  // Why: the right button is the camera's (the globe's camera controls
  // turn or tilt with it), and a press while keys are held would start a second
  // gesture over the first.
  it("starts no drag on the right button, or while a key is held", () => {
    const right = setup({ handle: "move" });
    right.element.dispatchEvent(
      pointer("pointerdown", { x: 0, y: 0 }, { button: 2 }),
    );
    expect(right.dispatched).toHaveLength(0);
    expect(right.log).not.toContain("lock:true");
    right.input.dispose();
    const keys = setup({ handle: "move" });
    key("keydown", "ArrowRight");
    keys.element.dispatchEvent(pointer("pointerdown", { x: 0, y: 0 }));
    expect(keys.dispatched).toHaveLength(1);
    expect(keys.input.gesture()).toBe("key");
    key("keyup", "ArrowRight");
    keys.input.dispose();
  });

  // Why: the window losing focus never delivers the keyup, so a hold
  // would otherwise run for ever; what the creator saw move is kept.
  it("writes a key hold when the window loses focus", () => {
    const t = setup();
    key("keydown", "ArrowRight");
    window.dispatchEvent(new Event("blur"));
    expect(t.commits).toHaveLength(1);
    expect(t.dispatched.at(-1)).toEqual(editorViewActions.gestureEnded());
    t.input.dispose();
  });

  // Why: Esc or a click elsewhere while an arrow is held changes the
  // selection; the nudges already shown on the screen are the creator's
  // and must be kept, not silently thrown away.
  it("writes a key hold when the selection changes under it", () => {
    const t = setup();
    key("keydown", "ArrowRight");
    key("keydown", "ArrowRight");
    t.setSelected(null);
    t.input.frame();
    expect(t.commits).toEqual([
      {
        kind: "pose",
        ref: PIN_REF,
        geo: nudgedGeo(
          nudgedGeo(PIN.pose, 0.1, 0, WORLD.groundAt),
          0.1,
          0,
          WORLD.groundAt,
        ),
      },
    ]);
    key("keyup", "ArrowRight");
    expect(t.commits).toHaveLength(1);
    t.input.dispose();
  });

  // Why: a key pressed after the selection changed but before the next
  // frame noticed it must not fold into the old hold or drop it: the old
  // selection's nudges are written first.
  it("writes a key hold when a key arrives for another selection before the next frame", () => {
    const t = setup();
    key("keydown", "ArrowRight");
    t.setSelected("c1");
    key("keydown", "ArrowRight");
    expect(t.commits).toEqual([
      {
        kind: "pose",
        ref: PIN_REF,
        geo: nudgedGeo(PIN.pose, 0.1, 0, WORLD.groundAt),
      },
    ]);
    key("keyup", "ArrowRight");
    t.input.dispose();
  });

  // Why: the camera's coast still moving when the gizmo is
  // grabbed would move the object under a still pointer; the camera is
  // stopped before the gesture reads where the pointer is.
  it("locks the camera before the gesture reads the ground under the press", () => {
    const reads: string[] = [];
    const world: GestureWorld = {
      ...WORLD,
      groundUnder: (p) => {
        reads.push("ground");
        return WORLD.groundUnder(p);
      },
    };
    const t = setup({ handle: "move", world });
    t.scene.lockCamera = vi.fn((on: boolean) => {
      reads.push(`lock:${String(on)}`);
    });
    t.element.dispatchEvent(pointer("pointerdown", { x: 0, y: 0 }));
    expect(reads[0]).toBe("lock:true");
    expect(reads).toContain("ground");
    t.input.dispose();
  });
});

describe("the pointer's feedback", () => {
  // Why: a hover test raycasts the scene; over a dock (the tree, the
  // inspector) the pointer is not over the scene, and the cursor there is
  // the dock's.
  it("asks for the handle under the mouse only over the scene", () => {
    const t = setup({ handle: "move" });
    t.dock.dispatchEvent(pointer("pointermove", { x: 5, y: 5 }));
    expect(t.scene.handleAt).not.toHaveBeenCalled();
    expect(t.scene.hover).not.toHaveBeenCalled();
    t.element.dispatchEvent(pointer("pointermove", { x: 5, y: 5 }));
    expect(t.scene.hover).toHaveBeenCalledWith("move");
    expect(t.element.style.cursor).toBe("grab");
    t.input.dispose();
  });

  // Why: a drag over ground that has not loaded yet waits, and the object
  // stands still; without a sign the creator would think the drag broke.
  it("shows a progress cursor while the drag waits for its ground", () => {
    let loaded = true;
    const world: GestureWorld = {
      ...WORLD,
      groundUnder: (p) =>
        loaded ? WORLD.groundUnder(p) : { miss: "not-loaded" },
    };
    const t = setup({ handle: "move", world });
    t.element.dispatchEvent(pointer("pointerdown", { x: 0, y: 0 }));
    expect(t.element.style.cursor).toBe("grabbing");
    loaded = false;
    window.dispatchEvent(
      pointer("pointermove", { x: 10, y: 0 }, { buttons: 1 }),
    );
    t.input.frame();
    expect(t.element.style.cursor).toBe("progress");
    loaded = true;
    t.input.frame();
    expect(t.element.style.cursor).toBe("grabbing");
    window.dispatchEvent(pointer("pointerup", { x: 10, y: 0 }));
    expect(t.element.style.cursor).toBe("");
    expect(t.commits).toHaveLength(1);
    t.input.dispose();
  });
});

describe("the keys with nothing selected", () => {
  // Why: the design takes only the arrows from the page when nothing is
  // selected (they would scroll it); Q, E and the page keys keep their
  // ordinary meaning.
  it("take the arrows from the page, and leave Q, E, PageUp and PageDown", () => {
    const t = setup({ selected: null });
    expect(tap("ArrowRight").defaultPrevented).toBe(true);
    expect(tap("ArrowUp", { alt: true }).defaultPrevented).toBe(true);
    for (const code of ["KeyQ", "KeyE", "PageUp", "PageDown"]) {
      expect(tap(code).defaultPrevented, code).toBe(false);
    }
    expect(t.dispatched).toHaveLength(0);
    t.input.dispose();
  });
});

// Why: a locked station's pose keys must move nothing and say why, once
// per press - not once per repeat of a held key - while its delete and
// copy keys still work.
describe("the keys on a locked station", () => {
  const LOCKED: GestureTarget = {
    ref: { kind: "station", id: "st" },
    pose: { lat: 48.1, lon: 11.5, alt: 520, headingDeg: 0 },
    turns: STATION_PLACEMENT.turns,
    lifts: STATION_PLACEMENT.lifts,
    extent: {
      kind: "reach",
      field: "foundRadiusM",
      label: "Found radius",
      meaning: "How near a visitor comes before it counts as found",
      min: 2,
      max: 300,
      value: 12,
    },
    centre: { x: 0, y: 0, z: 0 },
    locked: true,
  };

  it("nudge, turn and lift nothing, say why once a press, and leave delete and copy", () => {
    const t = setup({ selected: "station:st" });
    t.scene.target = (id) => (id === "station:st" ? LOCKED : null);
    tap("ArrowRight");
    tap("KeyE");
    tap("PageUp");
    const held = new KeyboardEvent("keydown", {
      code: "ArrowLeft",
      key: "ArrowLeft",
      repeat: true,
      cancelable: true,
    });
    window.dispatchEvent(held);
    expect(t.commits).toEqual([]);
    expect(t.dispatched).toEqual([]);
    expect(t.page.say).toHaveBeenCalledTimes(3);
    expect(t.page.say).toHaveBeenCalledWith(STATION_LOCKED);
    tap("Delete");
    expect(t.page.remove).toHaveBeenCalledWith("station:st");
    t.input.dispose();
  });
});

describe("the ground menu", () => {
  function context(target: EventTarget, at: ScreenPoint): MouseEvent {
    const event = new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      clientX: at.x,
      clientY: at.y,
      button: 2,
    });
    target.dispatchEvent(event);
    return event;
  }

  // Why: "New station here" puts a station exactly where the creator
  // points; the place must be the ground under the pointer, with the
  // ground's own height, so the station stands on it.
  it("a right click on the ground opens it at the pointer, with the ground's place", () => {
    const t = setup({ selected: null });
    t.element.dispatchEvent(
      pointer("pointerdown", { x: 30, y: 40 }, { button: 2, buttons: 2 }),
    );
    window.dispatchEvent(pointer("pointerup", { x: 30, y: 40 }, { button: 2 }));
    const event = context(t.element, { x: 30, y: 40 });
    // The browser's own menu does not open over the scene.
    expect(event.defaultPrevented).toBe(true);
    expect(t.page.groundMenu).toHaveBeenCalledTimes(1);
    expect(t.page.groundMenu).toHaveBeenCalledWith(
      { x: 30, y: 40 },
      {
        lat: PIN.pose.lat - 40 / 111_000,
        lon: PIN.pose.lon + 30 / 74_000,
        alt: 518.5,
      },
      null,
    );
    // A right click selects nothing.
    expect(t.page.select).not.toHaveBeenCalled();
    t.input.dispose();
  });

  it("opens it with no place where no ground has loaded under the pointer", () => {
    const t = setup({
      selected: null,
      world: { ...WORLD, groundUnder: () => ({ miss: "not-loaded" }) },
    });
    context(t.element, { x: 5, y: 5 });
    expect(t.page.groundMenu).toHaveBeenCalledWith({ x: 5, y: 5 }, null, null);
    t.input.dispose();
    const u = setup({
      selected: null,
      world: { ...WORLD, groundAt: () => null },
    });
    context(u.element, { x: 5, y: 5 });
    expect(u.page.groundMenu).toHaveBeenCalledWith({ x: 5, y: 5 }, null, null);
    u.input.dispose();
  });

  // Why: a right drag pans the camera; the browser sends its contextmenu
  // after the release, and a menu popping up at the end of every pan
  // would be in the way.
  it("a right drag (the camera's pan) opens nothing", () => {
    const t = setup({ selected: null });
    t.element.dispatchEvent(
      pointer("pointerdown", { x: 30, y: 40 }, { button: 2, buttons: 2 }),
    );
    window.dispatchEvent(
      pointer("pointermove", { x: 80, y: 40 }, { buttons: 2 }),
    );
    window.dispatchEvent(pointer("pointerup", { x: 80, y: 40 }, { button: 2 }));
    const event = context(t.element, { x: 80, y: 40 });
    expect(event.defaultPrevented).toBe(true);
    expect(t.page.groundMenu).not.toHaveBeenCalled();
    t.input.dispose();
  });

  it("a long press of a finger opens it, and its release selects nothing", () => {
    const t = setup({ selected: null, pick: "pin" });
    t.element.dispatchEvent(
      pointer("pointerdown", { x: 10, y: 10 }, { touch: true }),
    );
    // The browser sends the long press's contextmenu while the finger is down.
    context(t.element, { x: 10, y: 10 });
    expect(t.page.groundMenu).toHaveBeenCalledTimes(1);
    window.dispatchEvent(
      pointer("pointerup", { x: 10, y: 10 }, { touch: true }),
    );
    expect(t.page.select).not.toHaveBeenCalled();
    t.input.dispose();
  });

  // Why: iOS sends no contextmenu for a long press, so on an iPhone or
  // an iPad the ground menu had no way to open. The page times the press
  // itself; a browser that also sends its contextmenu must not open the
  // menu twice, and an orbit or a pinch must never open it.
  it("a finger held still opens it with no contextmenu from the browser, once, and its release selects nothing", () => {
    vi.useFakeTimers();
    try {
      const t = setup({ selected: null, pick: "pin" });
      t.element.dispatchEvent(
        pointer("pointerdown", { x: 10, y: 10 }, { touch: true }),
      );
      window.dispatchEvent(
        pointer("pointermove", { x: 13, y: 12 }, { touch: true }),
      );
      vi.advanceTimersByTime(LONG_PRESS.holdMs - 1);
      expect(t.page.groundMenu).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(t.page.groundMenu).toHaveBeenCalledTimes(1);
      expect(t.page.groundMenu).toHaveBeenCalledWith(
        { x: 10, y: 10 },
        expect.objectContaining({ alt: 518.5 }),
        "pin",
      );
      // A browser that sends its own contextmenu as well: still once.
      context(t.element, { x: 10, y: 10 });
      expect(t.page.groundMenu).toHaveBeenCalledTimes(1);
      window.dispatchEvent(
        pointer("pointerup", { x: 10, y: 10 }, { touch: true }),
      );
      expect(t.page.select).not.toHaveBeenCalled();
      t.input.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it("a finger that moves (the camera's orbit) or a second finger (a pinch) opens nothing", () => {
    vi.useFakeTimers();
    try {
      const t = setup({ selected: null });
      t.element.dispatchEvent(
        pointer("pointerdown", { x: 10, y: 10 }, { touch: true, id: 1 }),
      );
      window.dispatchEvent(
        pointer("pointermove", { x: 40, y: 10 }, { touch: true, id: 1 }),
      );
      vi.advanceTimersByTime(LONG_PRESS.holdMs * 2);
      window.dispatchEvent(
        pointer("pointerup", { x: 40, y: 10 }, { touch: true, id: 1 }),
      );
      t.element.dispatchEvent(
        pointer("pointerdown", { x: 10, y: 10 }, { touch: true, id: 2 }),
      );
      t.element.dispatchEvent(
        pointer("pointerdown", { x: 90, y: 10 }, { touch: true, id: 3 }),
      );
      vi.advanceTimersByTime(LONG_PRESS.holdMs * 2);
      expect(t.page.groundMenu).not.toHaveBeenCalled();
      t.input.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it("is not the docks': a right click on a dock opens nothing", () => {
    const t = setup({ selected: null });
    context(t.dock, { x: 5, y: 5 });
    expect(t.page.groundMenu).not.toHaveBeenCalled();
    expect(t.page.objectMenu).not.toHaveBeenCalled();
    t.input.dispose();
  });

  // Why: "Paste here" pastes into the station whose found circle was
  // pressed; the ground menu must name that station (the one a click
  // there would select), or none outside every circle.
  it("names the station whose circle the ground pressed is in", () => {
    const t = setup({ selected: null, pick: "station:a" });
    context(t.element, { x: 30, y: 40 });
    expect(t.page.groundMenu).toHaveBeenCalledWith(
      { x: 30, y: 40 },
      expect.objectContaining({ alt: 518.5 }),
      "station:a",
    );
    expect(t.page.objectMenu).not.toHaveBeenCalled();
    t.input.dispose();
  });
});

describe("the object menu", () => {
  function context(target: EventTarget, at: ScreenPoint): MouseEvent {
    const event = new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      clientX: at.x,
      clientY: at.y,
      button: 2,
    });
    target.dispatchEvent(event);
    return event;
  }

  // Why: a right click on an object acts on that object (Copy, Cut,
  // Paste, Duplicate, Delete), not on the ground behind it; the ground
  // menu would offer a new station where the creator pointed at a note.
  it("a right click on an object opens it for that object, not the ground menu", () => {
    const t = setup({ selected: null, object: "pin", pick: "pin" });
    t.element.dispatchEvent(
      pointer("pointerdown", { x: 30, y: 40 }, { button: 2, buttons: 2 }),
    );
    window.dispatchEvent(pointer("pointerup", { x: 30, y: 40 }, { button: 2 }));
    const event = context(t.element, { x: 30, y: 40 });
    expect(event.defaultPrevented).toBe(true);
    expect(t.page.objectMenu).toHaveBeenCalledTimes(1);
    expect(t.page.objectMenu).toHaveBeenCalledWith({ x: 30, y: 40 }, "pin");
    expect(t.page.groundMenu).not.toHaveBeenCalled();
    // The page selects it for the menu; the input selects nothing.
    expect(t.page.select).not.toHaveBeenCalled();
    t.input.dispose();
  });

  // Why: a browser that sends its contextmenu while the right button is
  // still down must still tell a click from a pan by the release.
  it("opens on the release of a right click whose contextmenu came while the button was down", () => {
    const t = setup({ selected: null, object: "pin" });
    t.element.dispatchEvent(
      pointer("pointerdown", { x: 30, y: 40 }, { button: 2, buttons: 2 }),
    );
    context(t.element, { x: 30, y: 40 });
    expect(t.page.objectMenu).not.toHaveBeenCalled();
    window.dispatchEvent(pointer("pointerup", { x: 30, y: 40 }, { button: 2 }));
    expect(t.page.objectMenu).toHaveBeenCalledWith({ x: 30, y: 40 }, "pin");
    t.input.dispose();
  });

  // Why: a phone has no right click: a finger held on an object opens
  // its menu, once, and lifting the finger selects nothing more.
  it("a finger held on an object opens it once, and its release selects nothing", () => {
    vi.useFakeTimers();
    try {
      const t = setup({ selected: null, object: "pin" });
      t.element.dispatchEvent(
        pointer("pointerdown", { x: 10, y: 10 }, { touch: true }),
      );
      vi.advanceTimersByTime(LONG_PRESS.holdMs);
      expect(t.page.objectMenu).toHaveBeenCalledTimes(1);
      expect(t.page.objectMenu).toHaveBeenCalledWith({ x: 10, y: 10 }, "pin");
      context(t.element, { x: 10, y: 10 });
      expect(t.page.objectMenu).toHaveBeenCalledTimes(1);
      window.dispatchEvent(
        pointer("pointerup", { x: 10, y: 10 }, { touch: true }),
      );
      expect(t.page.select).not.toHaveBeenCalled();
      expect(t.page.groundMenu).not.toHaveBeenCalled();
      t.input.dispose();
    } finally {
      vi.useRealTimers();
    }
  });
});

// Why: while the inspector waits for a click on the model (a note or a
// section placed), the press on the selected model must not start a move
// of it, and the click must answer the wait, not select something else
// (it would close the inspector the creator works in); a drag stays the
// camera's.
describe("a click the scene waits for", () => {
  it("answers the wait instead of selecting, and starts no gesture on a handle", () => {
    const t = setup({ handle: "move", pick: "station:a" });
    const answered: ScreenPoint[] = [];
    t.scene.clickWaited = () => true;
    t.scene.answerClick = (at) => {
      answered.push(at);
    };
    t.element.dispatchEvent(pointer("pointerdown", { x: 5, y: 5 }));
    window.dispatchEvent(pointer("pointerup", { x: 5, y: 5 }));
    expect(answered).toEqual([{ x: 5, y: 5 }]);
    expect(t.page.select).not.toHaveBeenCalled();
    expect(t.dispatched).toEqual([]);
    expect(t.scene.handleAt).not.toHaveBeenCalled();
    // A drag is the camera's: no answer.
    t.element.dispatchEvent(pointer("pointerdown", { x: 5, y: 5 }));
    window.dispatchEvent(
      pointer("pointermove", { x: 20, y: 5 }, { buttons: 1 }),
    );
    window.dispatchEvent(pointer("pointerup", { x: 20, y: 5 }));
    expect(answered).toHaveLength(1);
    t.input.dispose();
  });
});

describe("the globe's extras (`globe-gestures.ts`'s routes)", () => {
  // Why: on the globe the arrows with nothing selected are the camera's
  // ("camera-step") and a double click on the ground zooms toward it
  // ("camera-zoom"); a scene without the hooks keeps the old behaviour.
  it("step the camera by the arrows with nothing selected, and only then", () => {
    const t = setup({ selected: null });
    const steps: string[] = [];
    t.scene.stepCamera = (code) => {
      steps.push(code);
    };
    expect(tap("ArrowLeft").defaultPrevented).toBe(true);
    tap("ArrowUp");
    tap("KeyQ");
    expect(steps).toEqual(["ArrowLeft", "ArrowUp"]);
    t.setSelected("pin");
    tap("ArrowRight");
    expect(steps).toHaveLength(2);
    expect(t.commits).toHaveLength(1);
    t.input.dispose();
  });

  it("zoom toward a double click on nothing; one on an object frames it", () => {
    const t = setup({ pick: null });
    const zooms: ScreenPoint[] = [];
    t.scene.zoomTowards = (at) => {
      zooms.push(at);
    };
    t.element.dispatchEvent(
      new MouseEvent("dblclick", { bubbles: true, clientX: 7, clientY: 9 }),
    );
    expect(zooms).toEqual([{ x: 7, y: 9 }]);
    expect(t.scene.frame).not.toHaveBeenCalled();
    t.input.dispose();
    const u = setup({ pick: "pin" });
    u.scene.zoomTowards = (at) => {
      zooms.push(at);
    };
    u.element.dispatchEvent(
      new MouseEvent("dblclick", { bubbles: true, clientX: 7, clientY: 9 }),
    );
    expect(zooms).toHaveLength(1);
    expect(u.scene.frame).toHaveBeenCalledWith("pin");
    u.input.dispose();
  });

  // Why: on a phone the double tap is the double click; on the ground it
  // did nothing (only a hit was framed), so the globe's zoom toward a
  // point was out of a finger's reach.
  it("zoom toward a double tap on nothing; one on an object frames it", () => {
    const doubleTap = (t: ReturnType<typeof setup>) => {
      for (let i = 0; i < 2; i++) {
        t.element.dispatchEvent(
          pointer("pointerdown", { x: 7, y: 9 }, { touch: true }),
        );
        window.dispatchEvent(
          pointer("pointerup", { x: 7, y: 9 }, { touch: true }),
        );
      }
    };
    const zooms: ScreenPoint[] = [];
    const t = setup({ pick: null });
    t.scene.zoomTowards = (at) => {
      zooms.push(at);
    };
    doubleTap(t);
    expect(zooms).toEqual([{ x: 7, y: 9 }]);
    expect(t.scene.frame).not.toHaveBeenCalled();
    t.input.dispose();
    const u = setup({ pick: "pin" });
    u.scene.zoomTowards = (at) => {
      zooms.push(at);
    };
    doubleTap(u);
    expect(zooms).toHaveLength(1);
    expect(u.scene.frame).toHaveBeenCalledWith("pin");
    u.input.dispose();
  });

  // Why: after a finger's double tap Chromium may send a compatibility
  // dblclick too; zoomed (or framed) by both, one double tap would step
  // twice. The tap path answers a finger, the dblclick only a mouse.
  it("answer a double tap once when the browser adds a dblclick", () => {
    const zooms: ScreenPoint[] = [];
    const frames: number[] = [];
    for (const pick of [null, "pin"] as const) {
      const t = setup({ pick });
      t.scene.zoomTowards = (at) => {
        zooms.push(at);
      };
      for (let i = 0; i < 2; i++) {
        t.element.dispatchEvent(
          pointer("pointerdown", { x: 7, y: 9 }, { touch: true }),
        );
        window.dispatchEvent(
          pointer("pointerup", { x: 7, y: 9 }, { touch: true }),
        );
      }
      t.element.dispatchEvent(
        new MouseEvent("dblclick", { bubbles: true, clientX: 7, clientY: 9 }),
      );
      frames.push(vi.mocked(t.scene.frame).mock.calls.length);
      t.input.dispose();
    }
    expect(zooms).toEqual([{ x: 7, y: 9 }]);
    expect(frames).toEqual([0, 1]);
    // A mouse's double click after its own presses still zooms.
    const m = setup({ pick: null });
    m.scene.zoomTowards = (at) => {
      zooms.push(at);
    };
    for (let i = 0; i < 2; i++) {
      m.element.dispatchEvent(pointer("pointerdown", { x: 7, y: 9 }));
      window.dispatchEvent(pointer("pointerup", { x: 7, y: 9 }));
    }
    m.element.dispatchEvent(
      new MouseEvent("dblclick", { bubbles: true, clientX: 7, clientY: 9 }),
    );
    expect(zooms).toHaveLength(2);
    m.input.dispose();
  });
});

describe("the globe's routing table, event by event", () => {
  // Why: the globe editor shares this input, and the owner's routing table
  // (`globe-gestures.ts`) is the specification of who owns each event. This
  // replays every row against the real input and maps what the input DID
  // back to a route, so the two cannot drift apart unnoticed. The click
  // distance is the table's (`clickPx`), swept below and above it.
  const { dragPx } = GLOBE_GESTURES;

  /** The input with the globe's click distance and both extras wired. */
  function globeSetup(options: Parameters<typeof setup>[0]) {
    const t = setup({ ...options, clickPx: dragPx });
    const extras: string[] = [];
    t.scene.stepCamera = () => extras.push("camera-step");
    t.scene.zoomTowards = () => extras.push("camera-zoom");
    return { ...t, extras };
  }

  it("a left press on a handle edits, elsewhere it is the camera's", () => {
    for (const on of ["handle", "ground"] as const) {
      const t = globeSetup({ handle: on === "handle" ? "move" : null });
      t.element.dispatchEvent(pointer("pointerdown", { x: 0, y: 0 }));
      const did = t.dispatched.length > 0 ? "edit" : "camera";
      expect(did, on).toBe(
        routeGlobeInput({ kind: "press", button: "left", on }),
      );
      t.input.dispose();
    }
  });

  it("a left release selects, deselects or (after a drag) does nothing", () => {
    // dragPx itself too: the table and the input must agree at the line.
    for (const movedPx of [0, 3, dragPx - 0.5, dragPx, dragPx + 0.5, 12]) {
      for (const on of ["object", "ground"] as const) {
        const t = globeSetup({
          selected: null,
          pick: on === "object" ? "station:a" : null,
        });
        t.element.dispatchEvent(pointer("pointerdown", { x: 5, y: 5 }));
        const end = { x: 5 + movedPx, y: 5 };
        window.dispatchEvent(pointer("pointermove", end, { buttons: 1 }));
        window.dispatchEvent(pointer("pointerup", end));
        const calls = vi.mocked(t.page.select).mock.calls;
        const did =
          calls.length === 0
            ? "none"
            : calls[0]?.[0] === null
              ? "deselect"
              : "select";
        expect(did, `${on} ${String(movedPx)} px`).toBe(
          routeGlobeInput({ kind: "release", button: "left", on, movedPx }),
        );
        t.input.dispose();
      }
    }
  });

  it("a right click that did not move opens the menu", () => {
    const t = globeSetup({ selected: null });
    t.element.dispatchEvent(
      pointer("pointerdown", { x: 30, y: 40 }, { button: 2, buttons: 2 }),
    );
    t.element.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: 30,
        clientY: 40,
        button: 2,
      }),
    );
    window.dispatchEvent(pointer("pointerup", { x: 30, y: 40 }, { button: 2 }));
    const did =
      vi.mocked(t.page.groundMenu).mock.calls.length > 0 ? "menu" : "none";
    expect(did).toBe(
      routeGlobeInput({
        kind: "release",
        button: "right",
        on: "ground",
        movedPx: 0,
      }),
    );
    t.input.dispose();
  });

  it("a double click on an object selects and flies, on the ground zooms", () => {
    for (const on of ["object", "ground"] as const) {
      const t = globeSetup({ pick: on === "object" ? "station:a" : null });
      t.element.dispatchEvent(
        new MouseEvent("dblclick", { bubbles: true, clientX: 5, clientY: 5 }),
      );
      const did =
        vi.mocked(t.scene.frame).mock.calls.length > 0
          ? "select-and-fly"
          : (t.extras[0] ?? "none");
      expect(did, on).toBe(routeGlobeInput({ kind: "double", on }));
      t.input.dispose();
    }
  });

  // Why: the globe's controls pinch, twist and tilt with two fingers (the
  // lab's gestures); the input used to lock the camera for two fingers and
  // read them itself, which on the globe moved nothing. The input must
  // leave the controls free, and still cancel a handle drag the first
  // finger had started.
  it("two fingers are the camera's, a handle drag under the first cancelled", () => {
    for (const on of ["ground", "handle"] as const) {
      const t = globeSetup({ handle: on === "handle" ? "move" : null });
      const one = { x: 10, y: 10 };
      t.element.dispatchEvent(pointer("pointerdown", one, { touch: true }));
      t.element.dispatchEvent(
        pointer("pointerdown", { x: 60, y: 10 }, { id: 2, touch: true }),
      );
      for (let i = 1; i <= 4; i++) {
        window.dispatchEvent(
          pointer("pointermove", { x: 10 - i * 5, y: 10 }, { touch: true }),
        );
        window.dispatchEvent(
          pointer(
            "pointermove",
            { x: 60 + i * 5, y: 10 },
            { id: 2, touch: true },
          ),
        );
      }
      const locks = t.log.filter((l) => l.startsWith("lock:"));
      const locked = locks.at(-1) === "lock:true";
      const did = locked ? "none" : "camera";
      expect(did, on).toBe(routeGlobeInput({ kind: "fingers", on }));
      expect(t.commits, on).toEqual([]);
      // The cancel line is said exactly when a handle drag was cancelled.
      const saidCancel = vi
        .mocked(t.page.say)
        .mock.calls.some((call) => call[0] === TWO_FINGER_CANCEL);
      expect(saidCancel, on).toBe(on === "handle");
      window.dispatchEvent(pointer("pointerup", one, { touch: true }));
      window.dispatchEvent(
        pointer("pointerup", { x: 80, y: 10 }, { id: 2, touch: true }),
      );
      expect(
        t.log.filter((l) => l.startsWith("lock:")).at(-1) ?? "lock:false",
      ).toBe("lock:false");
      t.input.dispose();
    }
  });

  it("an arrow nudges the selection, or steps the camera without one", () => {
    for (const selected of [true, false]) {
      const t = globeSetup({ selected: selected ? "pin" : null });
      tap("ArrowRight");
      const did = t.commits.length > 0 ? "nudge" : (t.extras[0] ?? "none");
      expect(did, String(selected)).toBe(
        routeGlobeInput({ kind: "arrow", selected }),
      );
      t.input.dispose();
    }
  });
});

describe("the input's click distance", () => {
  // Why: one rule decides click or drag: a press that moved the click
  // distance or more is a drag. The globe's table puts its line there, and
  // the input follows the same `>=`: 4 px with a mouse, 8 px with a
  // finger, each a drag, just under them still a click.
  it("selects after a move just under the line, not on it", () => {
    for (const touch of [false, true]) {
      const line = touch ? INPUT.tapPx : INPUT.clickPx;
      for (const movedPx of [0, line - 0.5, line, line + 1]) {
        const t = setup({ selected: null, pick: "station:a" });
        const id = touch ? 7 : 1;
        t.element.dispatchEvent(
          pointer("pointerdown", { x: 5, y: 5 }, { id, touch }),
        );
        const end = { x: 5 + movedPx, y: 5 };
        window.dispatchEvent(
          pointer("pointermove", end, { id, touch, buttons: 1 }),
        );
        window.dispatchEvent(pointer("pointerup", end, { id, touch }));
        const selected = vi.mocked(t.page.select).mock.calls.length > 0;
        expect(
          selected,
          `${touch ? "finger" : "mouse"} ${String(movedPx)} px`,
        ).toBe(movedPx < line);
        t.input.dispose();
      }
    }
  });
});

describe("a second finger after a handle drag, on the globe", () => {
  /**
   * A stand-in for the globe's controls, as 3d-tiles-renderer 0.5.3 reads
   * pointers: its listeners run after the input's (which capture), see
   * only what arrives while the camera is free, and move the camera for a
   * tracked finger's move. The library's tracker never saw a finger
   * pressed while it was locked, and its lift then drops the wrong one.
   */
  function controlsDouble(t: ReturnType<typeof setup>) {
    let locked = false;
    const tracked = new Set<number>();
    let moves = 0;
    vi.mocked(t.scene.lockCamera).mockImplementation((on: boolean) => {
      locked = on;
      t.log.push(`lock:${String(on)}`);
    });
    t.element.addEventListener("pointerdown", (e) => {
      if (!locked) tracked.add(e.pointerId);
    });
    const onMove = (e: Event) => {
      if (!locked && tracked.has((e as PointerEvent).pointerId)) moves += 1;
    };
    const onUp = (e: Event) => {
      tracked.delete((e as PointerEvent).pointerId);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return {
      moves: () => moves,
      locked: () => locked,
      dispose() {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      },
    };
  }

  // Why: the first finger on a handle locks the controls before they see
  // it. A second finger cancelled the drag and used to free them, so they
  // tracked the second finger alone (a pan, not a pinch), and when the
  // first lifted the library dropped the second while it was still down.
  // The camera must stay still from the cancel until every finger is up,
  // and be free again after.
  it("keeps the camera still from the cancel until every finger is up", () => {
    const t = setup({ handle: "move" });
    const controls = controlsDouble(t);
    const one = { x: 10, y: 10 };
    const two = { x: 60, y: 10 };
    t.element.dispatchEvent(pointer("pointerdown", one, { touch: true }));
    t.element.dispatchEvent(
      pointer("pointerdown", two, { id: 2, touch: true }),
    );
    expect(vi.mocked(t.page.say)).toHaveBeenCalledWith(TWO_FINGER_CANCEL);
    window.dispatchEvent(pointer("pointerup", one, { touch: true }));
    for (let i = 1; i <= 4; i++) {
      window.dispatchEvent(
        pointer(
          "pointermove",
          { x: 60 + i * 10, y: 10 },
          { id: 2, touch: true },
        ),
      );
    }
    expect(controls.moves()).toBe(0);
    expect(controls.locked()).toBe(true);
    window.dispatchEvent(
      pointer("pointerup", { x: 100, y: 10 }, { id: 2, touch: true }),
    );
    expect(controls.locked()).toBe(false);
    expect(t.commits).toEqual([]);
    controls.dispose();
    t.input.dispose();
  });

  // Why: the fix must not take the pinch away where the controls saw the
  // first finger (it started on the ground): they get both.
  it("leaves both fingers to the camera when the first was not a drag", () => {
    const t = setup({ handle: null });
    const controls = controlsDouble(t);
    t.element.dispatchEvent(
      pointer("pointerdown", { x: 10, y: 10 }, { touch: true }),
    );
    t.element.dispatchEvent(
      pointer("pointerdown", { x: 60, y: 10 }, { id: 2, touch: true }),
    );
    window.dispatchEvent(
      pointer("pointermove", { x: 70, y: 10 }, { id: 2, touch: true }),
    );
    window.dispatchEvent(
      pointer("pointermove", { x: 0, y: 10 }, { touch: true }),
    );
    expect(controls.moves()).toBe(2);
    controls.dispose();
    t.input.dispose();
  });
});
