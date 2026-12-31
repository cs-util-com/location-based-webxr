// @vitest-environment jsdom
/**
 * Why these tests matter: the layer covers the whole scene, so a gesture it
 * reads wrong writes into a tour that exists only on this phone, and a layer
 * that stays where it should not be swallows every tap. They run the real
 * layer with the real maths and writer over a real tour document; the page
 * around it is played.
 */
import * as THREE from "three";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ArGestureLayerHost } from "../ar-gesture-host.js";
import {
  creatorSelectionActions,
  selectCreatorFingers,
} from "../creator-selection-slice.js";
import type { UndoOffer } from "../creator-undo.js";
import type { PoseEditOutcome } from "../object-editing.js";
import { inspectorTour } from "../test-support/inspector-tour.js";
import {
  createTourViewerSession,
  createTourViewerStore,
} from "../tour-viewer-session.js";
import type { DrawnItemInput } from "../visit-drawn-pose.js";
import { DEFAULT_GESTURE_PARAMS } from "./ar-gesture.js";
import { createArGestureLayer } from "./ar-gesture-layer.js";
import { GESTURE_HINTS } from "./ar-gesture-words.js";

// jsdom has no 2D canvas, so what is painted on one is stubbed.
vi.mock("../editor3d/editor3d-gizmo.js", async (original) => {
  const texture = new THREE.Texture();
  return {
    ...(await original<object>()),
    drawGizmoPictures: () => ({
      ...{ dot: texture, knob: texture, move: texture },
      ...{ bend: texture, point: texture },
    }),
  };
});
vi.mock("./ar-height-handle.js", async (original) => ({
  ...(await original<object>()),
  drawHandlePicture: () => new THREE.Texture(),
}));

type At = readonly [x: number, y: number];
type Nue = [number, number, number];
const RAD = Math.PI / 180;
const HINT = Object.fromEntries(GESTURE_HINTS);

/** A phone at eye height over the odometry's origin, looking north and a
 *  little down; the odometry itself is somewhere in the world and turned. */
function setUp(search = "") {
  document.head.replaceChildren();
  document.body.innerHTML = `<section id="ar-root"></section>`;
  const root = document.getElementById("ar-root") as HTMLElement;
  const store = createTourViewerStore();
  const ctx = createTourViewerSession(store);
  ctx.tourDocument.open(inspectorTour());
  ctx.arSessionGeneration = 1;

  const group = new THREE.Group();
  group.position.set(12, 2, -7);
  group.rotation.y = 0.9;
  group.updateMatrixWorld();
  const camera = new THREE.PerspectiveCamera(62, 412 / 915, 0.05, 200);
  camera.rotation.order = "YXZ";
  camera.position.set(0, 1.6, 0);
  camera.rotation.set(-20 * RAD, -90 * RAD, 0);
  group.add(camera);
  camera.updateMatrixWorld();

  /** Where each item stands (north, up, east) and faces. */
  const stands = new Map<
    string,
    { at: Nue; headingDeg: number; groundM?: number | null }
  >();
  const roots = new Map<string, THREE.Object3D>();
  for (const [n, kind] of ["model", "picture", "longText"].entries()) {
    const id = `free-${kind}`;
    stands.set(id, { at: [4, 0, n - 1], headingDeg: 0 });
    const drawing = new THREE.Group();
    drawing.position.set(4, 0, n - 1);
    group.add(drawing);
    roots.set(id, drawing);
  }
  const page = {
    session: true,
    outcome: "written" as PoseEditOutcome,
    refused: false,
    picked: null as string | null,
    surfaceAt: (() => null) as ArGestureLayerHost["surfaceAt"],
  };
  const object = (id: string) =>
    ctx.tourDocument.objects().find((o) => o.object.id === id)?.object;
  const drawn = (id: string): DrawnItemInput | null => {
    const item = object(id);
    const stand = stands.get(id);
    if (!page.session || item === undefined || stand === undefined) return null;
    const half = (-stand.headingDeg * RAD) / 2;
    return {
      visit: 1,
      ...{ alignment: null, zero: null },
      object: { ...item, groundM: stand.groundM ?? undefined },
      placement: {
        visit: 1,
        local: {
          position: stand.at,
          rotation: [0, Math.sin(half), 0, Math.cos(half)],
        },
      },
    } as unknown as DrawnItemInput;
  };
  const editPose = vi.fn<ArGestureLayerHost["editPose"]>((id, change) => {
    if (page.outcome !== "written") return page.outcome;
    const stand = stands.get(id)!;
    if ("to" in change) stand.at = [...change.to.position] as Nue;
    else if ("turnDeg" in change) stand.headingDeg += change.turnDeg;
    else {
      stand.at[1] += change.liftM;
      stand.groundM = change.groundM ?? null;
    }
    return "written";
  });
  const offers: UndoOffer[] = [];
  const log = vi.fn<ArGestureLayerHost["log"]>();
  const say = vi.fn<(text: string) => void>();
  const select = vi.fn((id: string | null) => {
    store.dispatch(creatorSelectionActions.selected({ id }));
  });
  const pick = vi.fn(() => page.picked);
  const layer = createArGestureLayer({
    ...{ ctx, root, say, log, select, pick, search, drawn, editPose },
    sayWritten: (writes) => writes,
    changed: () => undefined,
    pictureKept: () => Promise.resolve(true),
    offerUndo: (offer) => {
      offers.push(offer);
    },
    refuses: () => page.refused,
    surfaceAt: (ndc) => page.surfaceAt(ndc),
    camera: () => (page.session ? camera : null),
    worldGroup: () => (page.session ? group : null),
    rootOf: (id) => roots.get(id) ?? null,
  });
  store.subscribe(() => {
    layer.follow();
  });
  const el = root.querySelector<HTMLElement>(".ar-gestures")!;
  Object.defineProperties(el, {
    clientWidth: { value: 412 },
    clientHeight: { value: 915 },
  });
  const fire = (type: string, id: number, [x, y]: At, timeMs: number) => {
    const event = new MouseEvent(type, {
      ...{ bubbles: true, clientX: x, clientY: y },
    });
    Object.defineProperty(event, "pointerId", { value: id });
    Object.defineProperty(event, "isPrimary", { value: id === 0 });
    Object.defineProperty(event, "timeStamp", { value: timeMs });
    el.dispatchEvent(event);
  };
  let timeMs = 0;
  const frame = () => {
    timeMs += 16;
    layer.frame(0.016);
  };
  const down = (...at: At[]) => {
    at.forEach((p, id) => fire("pointerdown", id, p, timeMs));
  };
  /** A second finger comes down beside the first. */
  const join = (at: At) => {
    fire("pointerdown", 1, at, timeMs);
  };
  /** The fingers move, and no frame comes. */
  const slide = (...at: At[]) => {
    at.forEach((p, id) => fire("pointermove", id, p, timeMs));
  };
  const move = (...at: At[]) => {
    slide(...at);
    frame();
  };
  /** The fingers go up, and no frame comes. */
  const lift = (...at: At[]) => {
    at.forEach((p, id) => fire("pointerup", id, p, timeMs));
  };
  const up = (...at: At[]) => {
    lift(...at);
    frame();
  };
  return {
    ...{ store, ctx, page, layer, el, root, group, stands, roots, object },
    ...{
      editPose,
      offers,
      log,
      say,
      select,
      frame,
      down,
      join,
      move,
      slide,
      lift,
      up,
    },
    fingers: () => selectCreatorFingers(store.getState()),
    text: (name: string) =>
      el.querySelector<HTMLElement>(`.ar-gestures-${name}`)!.textContent,
    /** Selects an item and lets the layer take it. */
    take: (id: string) => {
      store.dispatch(creatorSelectionActions.selected({ id }));
      frame();
      frame();
    },
    /** Two fingers turned about each other by `deg`, on their arc. */
    twist: (deg: number, lift = true) => {
      down(...pair(160));
      for (let i = 1; i <= 10; i++) move(...pair(160, (deg * i) / 10));
      if (lift) up(...pair(160, deg));
    },
    /** Fingers from one set of points to another in ten steps, then up. */
    drag: (from: readonly At[], to: readonly At[], lift = true) => {
      down(...from);
      for (let i = 1; i <= 10; i++) {
        move(
          ...from.map(([x, y], n): At => {
            const [toX, toY] = to[n]!;
            return [x + ((toX - x) * i) / 10, y + ((toY - y) * i) / 10];
          }),
        );
      }
      if (lift) up(...to);
    },
  };
}
type Page = ReturnType<typeof setUp>;

/** Where the item's drawing is, in the odometry (north, up, east). */
function seen(page: Page, id: string): THREE.Vector3 {
  const root = page.roots.get(id)!;
  root.updateWorldMatrix(true, false);
  return page.group.worldToLocal(
    new THREE.Vector3().setFromMatrixPosition(root.matrixWorld),
  );
}
const timed = (page: Page) =>
  page.log.mock.calls
    .map(([action]) => action)
    .filter((a) => a.type === "tourAuthoring/gestureTimed");

/** Two fingers around the screen's middle, `gap` apart, turned by `deg`. */
const pair = (gap: number, deg = 0, dy = 0): [At, At] => {
  const [c, s] = [Math.cos(deg * RAD), Math.sin(deg * RAD)];
  const half = gap / 2;
  return [
    [206 - half * c, 780 - half * s + dy],
    [206 + half * c, 780 + half * s + dy],
  ];
};

beforeEach(() => {
  document.body.replaceChildren();
});

describe("where the layer is", () => {
  it("is over the scene while an item is selected and its sheet is closed", () => {
    const page = setUp();
    page.frame();
    expect(page.el.hidden).toBe(true);
    page.take("free-model");
    expect(page.el.hidden).toBe(false);
    expect(page.fingers().ready).toBe(true);
    page.store.dispatch(creatorSelectionActions.sheetOpening());
    expect(page.el.hidden).toBe(true);
    page.store.dispatch(creatorSelectionActions.sheetOpened());
    page.frame();
    expect(page.el.hidden).toBe(true);
    page.store.dispatch(creatorSelectionActions.sheetClosed());
    page.frame();
    expect(page.el.hidden).toBe(false);
  });

  // Why: a station has a line and a ring of its own, and an item the visit
  // cannot place has nothing to hold. A layer over either swallows the taps.
  it("is not there for a station, nor without a session", () => {
    const page = setUp();
    page.take("station:gate");
    expect(page.el.hidden).toBe(true);
    page.page.session = false;
    page.take("free-model");
    expect(page.el.hidden).toBe(true);
    expect(page.fingers().ready).toBe(false);
  });

  // Why: the browser sends a tap on the overlay to the session too, and the
  // scene would pick a second time through the page's own listener.
  it("keeps its taps from the session", () => {
    const page = setUp();
    page.take("free-model");
    const event = new Event("beforexrselect", {
      ...{ bubbles: true, cancelable: true },
    });
    page.el.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });
});

describe("a finger", () => {
  it("moves the item: shown under it at once, written once, when it lifts", () => {
    const page = setUp();
    page.take("free-model");
    page.drag([[206, 600]], [[206, 480]], false);
    expect(page.editPose).not.toHaveBeenCalled();
    expect(page.fingers().held).toBe(true);
    const shown = seen(page, "free-model");
    expect(shown.x).toBeGreaterThan(4.5);
    expect(page.text("value")).toMatch(/^\d+\.\d\d m$/);
    page.up([206, 480]);
    expect(page.editPose).toHaveBeenCalledTimes(1);
    const [id, change, kind] = page.editPose.mock.calls[0]!;
    expect([id, kind]).toEqual(["free-model", "move"]);
    // It is written where it was shown, and stays shown there.
    const { position } = (change as { to: { position: Nue } }).to;
    position.forEach((v, i) => expect(v).toBeCloseTo(shown.getComponent(i), 5));
    expect(seen(page, "free-model").distanceTo(shown)).toBeLessThan(1e-6);
    expect(page.fingers()).toMatchObject({ held: false, used: ["move"] });
    expect(page.text("value")).toBe("");
  });

  it("taps: another item is taken, empty ground lets go", () => {
    const page = setUp();
    page.take("free-model");
    page.page.picked = "free-picture";
    page.down([100, 300]);
    page.up([100, 300]);
    expect(page.select.mock.calls).toEqual([["free-picture"]]);
    page.page.picked = null;
    page.frame();
    page.down([100, 300]);
    page.up([100, 300]);
    expect(page.select.mock.calls).toEqual([["free-picture"], [null]]);
    expect(page.el.hidden).toBe(true);
    expect(page.editPose).not.toHaveBeenCalled();
  });
});

describe("two fingers", () => {
  it("turn the item by half their twist", () => {
    const page = setUp();
    page.take("free-picture");
    page.twist(60);
    expect(page.editPose.mock.calls.map(([, , kind]) => kind)).toEqual([
      "turn",
    ]);
    // The first degrees decide that it is a twist.
    expect(page.stands.get("free-picture")!.headingDeg).toBeGreaterThan(20);
    expect(page.stands.get("free-picture")!.headingDeg).toBeLessThan(35);
  });

  it("size it, as one step with its Undo", () => {
    const page = setUp();
    page.take("free-picture");
    page.drag(pair(100), pair(200));
    const width = () =>
      (page.object("free-picture") as { widthM: number }).widthM;
    expect(width()).toBeGreaterThan(1.7);
    expect(page.offers).toHaveLength(1);
    void page.offers[0]!.run(false);
    expect(width()).toBe(1);
  });

  it("lift it, with its place and size untouched", () => {
    const page = setUp();
    page.take("free-model");
    page.drag(pair(160), pair(160, 0, -150));
    const { at, headingDeg } = page.stands.get("free-model")!;
    expect(at[1]).toBeGreaterThan(0.3);
    expect([at[0], at[2], headingDeg]).toEqual([4, -1, 0]);
    expect(page.editPose).toHaveBeenCalledTimes(1);
  });

  // Why: a reading sign always faces the reader. Turning in the hand and back on
  // letting go would say that it can be turned.
  it("leave an item that cannot turn as it is", () => {
    const page = setUp();
    page.take("free-longText");
    const before = seen(page, "free-longText");
    page.twist(60, false);
    expect(page.fingers().held).toBe(false);
    expect(page.text("value")).toBe("");
    expect(page.roots.get("free-longText")!.matrixAutoUpdate).toBe(true);
    expect(seen(page, "free-longText").distanceTo(before)).toBeLessThan(1e-9);
    page.up(...pair(160, 60));
    expect(page.editPose).not.toHaveBeenCalled();
    expect(page.say).not.toHaveBeenCalled();
  });
});

describe("a gesture that is not written", () => {
  // Why: after a refusal the screen must show the tour, not the wish.
  it("leaves the item where it stands when it is refused", () => {
    const page = setUp();
    page.page.refused = true;
    page.take("free-model");
    page.drag([[206, 600]], [[206, 480]]);
    expect(seen(page, "free-model").toArray()).toEqual([
      expect.closeTo(4, 6),
      expect.closeTo(0, 6),
      expect.closeTo(-1, 6),
    ]);
    expect(page.fingers()).toMatchObject({ held: false, used: [] });
  });

  // Why: the page draws the item anew at the place it asks about, and that
  // takes as long as its file does. Shown at its old place until then, it
  // would jump back under the question and forth again.
  it("leaves the item where the finger put it while the page asks about it", () => {
    const page = setUp();
    page.page.outcome = "asking";
    page.take("free-model");
    page.drag([[206, 600]], [[206, 480]], false);
    const put = seen(page, "free-model");
    expect(put.x).toBeGreaterThan(4.5);
    page.up([206, 480]);
    page.frame();
    expect(page.editPose).toHaveBeenCalledTimes(1);
    expect(seen(page, "free-model").distanceTo(put)).toBeLessThan(1e-6);
    expect(page.fingers()).toMatchObject({ held: false, used: [] });
  });

  // Why: a finger lifted after the end would write into a visit that is
  // over, or into the item that was selected before.
  it.each([
    [
      "the selection changes",
      (p: Page) => {
        p.store.dispatch(
          creatorSelectionActions.selected({ id: "free-picture" }),
        );
      },
    ],
    [
      "the session ends",
      (p: Page) => {
        p.layer.end();
      },
    ],
    [
      "the sheet is asked for",
      (p: Page) => {
        p.store.dispatch(creatorSelectionActions.sheetOpening());
      },
    ],
  ])("is dropped when %s", (_, happen) => {
    const page = setUp();
    page.take("free-model");
    page.drag([[206, 600]], [[206, 480]], false);
    happen(page);
    expect(page.el.hidden).toBe(true);
    expect(page.fingers()).toMatchObject({ ready: false, held: false });
    page.up([206, 480]);
    page.frame();
    expect(page.editPose).not.toHaveBeenCalled();
    expect(seen(page, "free-model").x).toBeCloseTo(4, 6);
  });
});

/** A level mesh, `heightAt` an easting, as the phone's rays meet it. */
function floorOf(
  page: Page,
  heightAt: (east: number) => number,
): NonNullable<ArGestureLayerHost["surfaceAt"]> {
  const camera = page.group.children.find(
    (c) => c instanceof THREE.PerspectiveCamera,
  ) as THREE.PerspectiveCamera;
  return ({ x, y }) => {
    const eye = camera.position;
    const far = page.group.worldToLocal(
      new THREE.Vector3(x, y, 0.5).unproject(camera),
    );
    // The higher surface is met first.
    for (const height of [0.5, 0.3, 0.2, 0.16, 0.1, 0]) {
      const t = (eye.y - height) / (eye.y - far.y);
      const north = eye.x + (far.x - eye.x) * t;
      const east = eye.z + (far.z - eye.z) * t;
      if (t > 0 && heightAt(east) === height) {
        return { x: east, y: height, z: -north, up: 1 };
      }
    }
    return null;
  };
}

/** Gives the item's drawing a body, `h` high from `edgeM` over its pose. */
function body(page: Page, id: string, h: number, edgeM: number) {
  const root = page.roots.get(id)!;
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(1, h, 0.1).translate(0, edgeM + h / 2, 0),
    new THREE.MeshBasicMaterial(),
  );
  root.add(mesh);
  return root;
}

describe("the height of an item at the ring", () => {
  const FLOOR = 0;
  const RING = 0.1;
  /** A picture 0.6 m high whose middle is at `y`, taken in hand. */
  function picture(y: number, mesh: number | null) {
    const page = setUp();
    if (mesh !== null) page.page.surfaceAt = floorOf(page, () => mesh);
    page.stands.get("free-picture")!.at[1] = y;
    page.roots.get("free-picture")!.position.y = y;
    body(page, "free-picture", 0.6, -0.3);
    page.take("free-picture");
    return page;
  }
  const at = (page: Page, id = "free-picture", ringUp = 1) =>
    page.layer.heightAtRing(id, RING, ringUp);

  // Why: at the ring's own height the lower half of it is under the floor.
  it("is as far over the new ground as it hung over the old one", () => {
    expect(at(picture(1.5, FLOOR))).toBeCloseTo(RING + 1.5, 2);
  });

  // Why: on a table it stands, and must not float at the table's height over
  // the floor it is moved to. The scanned mesh lies some centimetres off.
  it.each([0.5, 0.3])(
    "puts one that stands on its lower edge (mesh at %s)",
    (mesh) => {
      expect(at(picture(0.8, mesh))).toBeCloseTo(RING + 0.3, 6);
    },
  );

  // Why: a phone without a mesh knows no ground but the ring's.
  it("keeps the height of a hanging one where no mesh showed the ground", () => {
    expect(at(picture(1.5, null))).toBeCloseTo(1.5, 6);
    expect(at(picture(0.35, null))).toBeCloseTo(RING + 0.3, 6);
  });

  // Why: without a mesh a model up a slope is no sign that it hangs. It goes
  // onto the ring, as it always did.
  it("puts one that stands on its pose there where no mesh showed the ground", () => {
    const page = setUp();
    page.stands.get("free-model")!.at[1] = 0.6;
    body(page, "free-model", 1.5, 0);
    page.take("free-model");
    expect(at(page, "free-model")).toBeCloseTo(RING, 6);
  });

  // Why: a new model's pose goes to the ring, wherever in it the pose is. The
  // same model moved must not come to stand otherwise.
  it.each([null, FLOOR])(
    "puts a model whose pose is its middle there as a new one (mesh: %s)",
    (mesh) => {
      const page = setUp();
      if (mesh !== null) page.page.surfaceAt = floorOf(page, () => mesh);
      const y = mesh === null ? 1.5 : 0;
      page.stands.get("free-model")!.at[1] = y;
      page.roots.get("free-model")!.position.y = y;
      body(page, "free-model", 2, -1);
      page.take("free-model");
      expect(at(page, "free-model")).toBeCloseTo(RING, 6);
    },
  );

  // Why: a new model whose pose is its middle stands half in the floor, so its
  // creator raises it until it stands on it. Its lower edge is on the floor
  // then as before, and the next move put it back into the floor by half.
  it.each([
    ["raised onto the floor", 1, 1],
    ["raised by half of that", 0.5, 0.5],
    ["raised over the floor", 1.35, 1.35],
    ["as it was placed", 0, 0],
    ["as it was placed, the mesh 0.3 m too low", 0.3, 0],
  ])("keeps what a model was raised by: %s", (_, raisedM, keptM) => {
    const page = setUp();
    page.page.surfaceAt = floorOf(page, () => 0);
    page.stands.get("free-model")!.at[1] = raisedM;
    page.roots.get("free-model")!.position.y = raisedM;
    body(page, "free-model", 2, -1);
    page.take("free-model");
    // Seen once is enough: the creator turns to the new place.
    page.page.surfaceAt = () => null;
    for (let i = 0; i < 60; i++) page.frame();
    expect(at(page, "free-model")).toBeCloseTo(RING + keptM, 6);
  });

  // Why: a sound's icon floats over its spot. Its pose stays the spot.
  it("sinks none whose drawing begins over its pose", () => {
    const page = setUp();
    body(page, "free-model", 0.3, 0.6);
    page.take("free-model");
    expect(at(page, "free-model")).toBeCloseTo(RING, 6);
  });

  // Why: the ring can lie on a wall, on a phone without a mesh too. A picture
  // goes to the spot it shows, and not a metre and a half over it.
  it.each([null, FLOOR])("is the ring's own on a wall (mesh: %s)", (mesh) => {
    const page = picture(1.5, mesh);
    expect(at(page, "free-picture", 0.1)).toBeNull();
    expect(at(page, "free-picture", 0.9)).not.toBeNull();
  });

  it("is the ring's own for an item it does not know", () => {
    expect(at(picture(1.5, FLOOR), "free-model")).toBeNull();
  });

  // Why: a creator tries a spot, takes it back and tries again, still facing
  // the new place. What was seen under the item where it stands again was
  // forgotten, and a model on a string lay on the floor at the second try.
  // Over a table it must not gain the table's height at each try either.
  it.each([
    [0, 0],
    [0, 60],
    [0.5, 0],
    [0.5, 60],
  ])(
    "is the same after an Undo out of sight (ground at %s, looked for %s frames)",
    (groundM, frames) => {
      const page = setUp();
      const stand = page.stands.get("free-model")!;
      page.page.surfaceAt = floorOf(page, () => groundM);
      stand.at[1] = groundM + 1.5;
      body(page, "free-model", 0.6, 0);
      page.take("free-model");
      const before = [...stand.at] as Nue;
      for (let i = 0; i < 3; i++) {
        const y = at(page, "free-model");
        expect(y).toBeCloseTo(RING + 1.5, 6);
        page.page.surfaceAt = floorOf(page, () => 0.1);
        stand.at = [5, y!, 1];
        for (let n = 0; n <= frames; n++) page.frame();
        page.page.surfaceAt = () => null;
        stand.at = [...before];
        page.frame();
      }
    },
  );

  // Why: a model that reaches under its pose is over the floor by its pose, not
  // by its lower edge. Pushed into the ground its record says where that is,
  // and the floor seen before was forgotten: after the Undo the model counted
  // as raised by all it reaches down, and stood that much too high at the ring.
  it.each(
    [0.2, 0.35, 0.5, 1].flatMap((reachM) =>
      [0, 60].flatMap((frames) =>
        [0, 0.5].map((raisedM) => ({ reachM, frames, raisedM })),
      ),
    ),
  )(
    "is the same after a push into the ground and an Undo out of sight (reaches $reachM m under its pose, raised $raisedM m, looked for $frames frames)",
    ({ reachM, frames, raisedM }) => {
      const page = setUp();
      page.page.surfaceAt = floorOf(page, () => 0);
      const stand = page.stands.get("free-model")!;
      stand.at[1] = raisedM;
      page.roots.get("free-model")!.position.y = raisedM;
      body(page, "free-model", 2, -reachM);
      page.take("free-model");
      const before = [...stand.at] as Nue;
      const first = at(page, "free-model");
      expect(first).toBeCloseTo(RING + raisedM, 6);
      page.drag(pair(160), pair(160, 0, 400));
      expect(stand.groundM).toBeGreaterThan(0);
      for (let n = 0; n <= frames; n++) page.frame();

      page.page.surfaceAt = () => null;
      Object.assign(stand, { at: before, groundM: null });
      page.frame();
      expect(at(page, "free-model")).toBeCloseTo(first!, 6);
    },
  );

  // Why: a tap that seems to do nothing is made again at once. The next look
  // at the ground was up to half a second away, and till then the item counted
  // as one that stands.
  it("is the same at a second tap a quarter of a second later", () => {
    const page = setUp();
    page.page.surfaceAt = floorOf(page, () => 0.1);
    const stand = page.stands.get("free-model")!;
    stand.at[1] = 1.6;
    body(page, "free-model", 0.6, 0);
    page.take("free-model");
    stand.at = [5, at(page, "free-model")!, 1];
    for (let ms = 0; ms < 250; ms += 16) page.frame();
    expect(at(page, "free-model")).toBeCloseTo(RING + 1.5, 6);
  });

  // Why: how deep it stands is its record's word, which the move keeps.
  it("is left to the record for an item in the ground", () => {
    const page = setUp();
    const stand = page.stands.get("free-model")!;
    Object.assign(stand, { at: [4, -0.3, -1], groundM: 0.3 });
    page.take("free-model");
    expect(at(page, "free-model")).toBeNull();
  });
});

describe("the ground", () => {
  // Why: the item would leap under the finger if the mesh found a floor in
  // the middle of a drag.
  it("is looked for between gestures and kept during one", () => {
    const page = setUp();
    page.take("free-model");
    const asked = vi.fn(() => null);
    page.page.surfaceAt = asked;
    page.down([206, 600]);
    for (let i = 0; i < 100; i++) page.move([206, 600 - i]);
    expect(asked).not.toHaveBeenCalled();
    page.up([206, 500]);
    page.frame();
    expect(asked).toHaveBeenCalled();
  });

  // Why: an Undo, or the visit finding its place better, moves the item while
  // the ground is looked for. A table's height under an item that stands
  // beside the table now would be the plane the next finger drags it on.
  it("is looked for from the start again where the item was moved meanwhile", () => {
    const page = setUp();
    const stand = page.stands.get("free-model")!;
    stand.at[1] = 1;
    page.take("free-model");
    page.frame();
    // A table 0.5 m high under the item, the floor beside it.
    let answers = 0;
    page.page.surfaceAt = floorOf(page, (east) => (east < -0.5 ? 0.5 : 0));
    const inner = page.page.surfaceAt;
    page.page.surfaceAt = (ndc) => {
      answers += 1;
      return inner(ndc);
    };
    while (answers === 0) page.frame();
    stand.at = [4, 1, 0.6];
    for (let i = 0; i < 16; i++) page.frame();
    page.drag(pair(160), pair(160, 0, 700));
    // Pushed as far as it goes, it knows the floor it is in.
    expect(stand.at[1] + stand.groundM!).toBeCloseTo(0, 2);
  });

  // Why: one question is a raycast over the whole scanned mesh. All of a
  // look's in one frame would hold the picture up twice a second for as long
  // as an item is only selected.
  it("costs a resting item one question to the mesh per frame, and is still found", () => {
    const page = setUp();
    page.stands.get("free-model")!.at[1] = 1;
    page.take("free-model");
    page.frame();
    const asked: number[] = [];
    let answers = 0;
    const floor = floorOf(page, () => 0);
    page.page.surfaceAt = (ndc) => {
      answers += 1;
      return floor(ndc);
    };
    for (let i = 0; i < 120; i++) {
      answers = 0;
      page.frame();
      asked.push(answers);
    }
    expect(Math.max(...asked)).toBe(1);
    // A look every half second, each of more than one question.
    expect(asked.reduce((sum, n) => sum + n, 0)).toBeGreaterThan(4);
    // Pushed as far as it goes, it knows the floor it is in.
    page.drag(pair(160), pair(160, 0, 700));
    const { at, groundM } = page.stands.get("free-model")!;
    expect(at[1] + groundM!).toBeCloseTo(0, 2);
  });
});

// Why: what a creator pushes into the ground is cut there on every visitor's
// phone by the depth written here. Written by chance, too deep or lost at the
// next touch, it hides an item from everybody.
describe("an item pushed into the ground", () => {
  /** The two fingers go down by `px` after what tells them from a tap. */
  const push = (page: Page, px: number, lift = true) => {
    page.down(...pair(160));
    page.move(...pair(160, 0, 30));
    page.move(...pair(160, 0, 30 + px / 2));
    page.move(...pair(160, 0, 30 + px));
    if (lift) page.up(...pair(160, 0, 30 + px));
  };
  const CATCH = DEFAULT_GESTURE_PARAMS.catchPx;
  /** Where the drawing is cut, over its pose; null: nowhere. */
  const cutOf = (root: THREE.Object3D) =>
    (
      root.getObjectByName("ground-cut") as
        (THREE.Object3D & { groundM: number | null }) | undefined
    )?.groundM ?? null;

  it("rests on it first, and is then in it by what the words say", () => {
    const page = setUp();
    page.page.surfaceAt = floorOf(page, () => 0);
    const root = body(page, "free-model", 1.5, 0);
    page.take("free-model");
    push(page, CATCH - 4, false);
    expect(page.text("value")).toBe("0.00 m");
    expect(cutOf(root)).toBeNull();
    page.move(...pair(160, 0, 30 + CATCH + 60));
    expect(page.text("value")).toMatch(/^\d\d cm in the ground$/);
    const cm = Number.parseInt(page.text("value"), 10);
    expect(cutOf(root)).toBeCloseTo(cm / 100, 1);
    page.up(...pair(160, 0, 30 + CATCH + 60));
    const { at, groundM } = page.stands.get("free-model")!;
    expect(at[1]).toBeCloseTo(-cm / 100, 1);
    expect(groundM).toBeCloseTo(-at[1], 6);
  });

  it("leaves a tenth of itself, and 5 cm, over the ground", () => {
    for (const [height, deepest] of [
      [1.5, 1.35],
      [0.2, 0.15],
      [0.04, 0],
    ] as const) {
      const page = setUp();
      page.page.surfaceAt = floorOf(page, () => 0);
      body(page, "free-model", height, 0);
      page.take("free-model");
      push(page, 420);
      push(page, 420);
      expect(page.stands.get("free-model")!.at[1]).toBeCloseTo(-deepest, 6);
    }
  });

  // Why: a picture's pose is its middle. It touches the ground with its lower
  // edge, and is in it from there on.
  it("is counted from its lower edge", () => {
    const page = setUp();
    page.page.surfaceAt = floorOf(page, () => 0);
    const stand = page.stands.get("free-picture")!;
    stand.at[1] = 0.4;
    const root = body(page, "free-picture", 0.8, -0.4);
    root.position.y = 0.4;
    page.take("free-picture");
    push(page, CATCH - 4);
    expect(stand.at[1]).toBeCloseTo(0.4, 6);
    push(page, CATCH + 60, false);
    expect(page.text("value")).toMatch(/in the ground$/);
    page.up(...pair(160, 0, 30 + CATCH + 60));
    expect(stand.at[1]).toBeLessThan(0.35);
    expect(stand.at[1] + stand.groundM!).toBeCloseTo(0, 6);
  });

  // Why: seen again, the mesh lies a little elsewhere, and under an item in the
  // ground it shows the ground over its foot. Neither may change its depth.
  it("keeps its depth when it is touched again, whatever the mesh shows", () => {
    const page = setUp();
    const stand = page.stands.get("free-model")!;
    Object.assign(stand, { at: [4, -0.3, -1], groundM: 0.3 });
    page.page.surfaceAt = floorOf(page, () => 0.5);
    page.take("free-model");
    for (let i = 0; i < 80; i++) page.frame();
    page.twist(60);
    page.drag(pair(160), pair(160, 0, -40), false);
    expect(page.text("value")).toMatch(/^[12]\d cm in the ground$/);
  });

  it("goes along with the ground where a finger moves it, up and down", () => {
    const page = setUp();
    const stand = page.stands.get("free-model")!;
    Object.assign(stand, { at: [4, -0.2, -1], groundM: 0.2 });
    page.roots.get("free-model")!.position.y = -0.2;
    page.page.surfaceAt = floorOf(page, (east) => (east > 0 ? 0.5 : 0));
    page.take("free-model");
    page.drag([[60, 600]], [[380, 600]]);
    expect(stand.at[2]).toBeGreaterThan(0.2);
    expect(stand.at[1]).toBeCloseTo(0.3, 6);
    expect(seen(page, "free-model").y).toBeCloseTo(0.3, 6);
    page.roots.get("free-model")!.position.set(...stand.at);
    page.roots.get("free-model")!.matrixAutoUpdate = true;
    page.frame();
    page.drag([[380, 600]], [[60, 600]]);
    expect(stand.at[2]).toBeLessThan(0);
    expect(stand.at[1]).toBeCloseTo(-0.2, 6);
    expect(stand.groundM).toBe(0.2);
  });

  it("is not made smaller than what shows of it", () => {
    const page = setUp();
    const stand = page.stands.get("free-picture")!;
    Object.assign(stand, { at: [4, 0, 0], groundM: 0.2 });
    // Half a metre over its pose and half a metre under it.
    body(page, "free-picture", 1, -0.5);
    page.take("free-picture");
    page.drag(pair(300), pair(30));
    const { widthM } = page.object("free-picture") as { widthM: number };
    expect(0.5 * widthM - 0.2).toBeCloseTo(Math.max(0.05, 0.1 * widthM), 6);
  });

  // Why: without a mesh the plane under an item in the air is only made up for
  // the finger. An item pushed into it would be cut in the air.
  it("is not pushed into a ground that nothing shows", () => {
    const page = setUp();
    page.stands.get("free-model")!.at[1] = 1.4;
    page.take("free-model");
    push(page, 420);
    expect(page.stands.get("free-model")!).toMatchObject({ groundM: null });
    expect(page.stands.get("free-model")!.at[1]).toBeCloseTo(0.7, 6);
  });

  // Why: the scan ends somewhere. The ground seen where an item stood says
  // nothing about where a finger put it, and an item cut by it is cut wrong.
  it("is not pushed into the ground of where it stood before", () => {
    const page = setUp();
    page.page.surfaceAt = floorOf(page, () => 0);
    page.take("free-model");
    page.page.surfaceAt = () => null;
    const stand = page.stands.get("free-model")!;
    const before = [...stand.at];
    page.drag([[206, 600]], [[206, 480]]);
    expect(
      Math.hypot(stand.at[0] - before[0]!, stand.at[2] - before[2]!),
    ).toBeGreaterThan(0.1);
    page.frame();
    push(page, 420);
    expect(stand.groundM ?? null).toBeNull();
  });

  // Why: a creator moves an item and sets its height in one go, the first
  // finger never leaving the screen. No look at the ground comes between.
  it("is not pushed there either when a second finger joins the move", () => {
    const page = setUp();
    page.page.surfaceAt = floorOf(page, () => 0);
    page.take("free-model");
    page.page.surfaceAt = () => null;
    const stand = page.stands.get("free-model")!;
    const before = [...stand.at];
    page.drag([[160, 600]], [[160, 480]], false);
    // Past the time in which both fingers count as one gesture's start.
    for (let i = 0; i < 20; i++) page.frame();
    page.join([260, 480]);
    expect(
      Math.hypot(stand.at[0] - before[0]!, stand.at[2] - before[2]!),
    ).toBeGreaterThan(0.1);
    for (let y = 480; y <= 900; y += 42) page.move([160, y], [260, y]);
    page.up([160, 900], [260, 900]);
    expect(stand.groundM ?? null).toBeNull();
  });

  // Why: "Move to the ring" and Undo move the selected item without a finger,
  // and the ring reaches farther than the scan. Cut at the height of the floor
  // it stood on before, the item is cut wrong for every visitor.
  it.each([
    ["by the page", [6, 0.8, 2]],
    ["by an Undo", [2, 0.8, 0.5]],
  ] as const)(
    "is not pushed into the ground of where it stood before it was moved %s",
    (_, there) => {
      const page = setUp();
      page.page.surfaceAt = floorOf(page, () => 0);
      const stand = page.stands.get("free-model")!;
      page.take("free-model");
      page.page.surfaceAt = () => null;
      stand.at = [...there];
      page.frame();
      push(page, 700);
      push(page, 700);
      expect(stand.groundM ?? null).toBeNull();
    },
  );

  // Why: the control. Looking away from a floor that was seen does not unsee
  // it, or an item could be pushed in only while the scan is on the screen.
  it("is pushed into a ground that was seen where it still stands", () => {
    const page = setUp();
    page.page.surfaceAt = floorOf(page, () => 0);
    page.take("free-model");
    page.page.surfaceAt = () => null;
    for (let i = 0; i < 80; i++) page.frame();
    push(page, 420);
    expect(page.stands.get("free-model")!.groundM).toBeGreaterThan(0.1);
  });

  // Why: low things are where that is easiest got wrong: a bench, a step, a
  // picture low on a wall. The hint may not promise it there either.
  it("is not pushed into its own lower edge without a mesh, and is not told to", () => {
    const page = setUp();
    const stand = page.stands.get("free-model")!;
    stand.at[1] = 0.4;
    page.take("free-model");
    page.drag([[206, 600]], [[206, 480]]);
    page.twist(60);
    page.drag(pair(160), pair(300));
    expect(page.text("hint")).toBe(HINT["lift"]);
    push(page, 420);
    expect(stand.at[1]).toBeCloseTo(0.4, 6);
    expect(stand.groundM ?? null).toBeNull();
  });

  // Why: a scanned mesh lies up to a few decimetres off. An item that only
  // stands on the real floor would lose its lower part to every visitor by a
  // touch that lifts it.
  it("is in none by a mesh that lies too high under an item that stands", () => {
    for (const meshM of [0.1, 0.16, 0.2, 0.3]) {
      const page = setUp();
      page.page.surfaceAt = floorOf(page, () => meshM);
      const stand = page.stands.get("free-picture")!;
      stand.at[1] = 0.5;
      body(page, "free-picture", 1, -0.5).position.y = 0.5;
      page.take("free-picture");
      page.drag(pair(160), pair(160, 0, -32));
      expect(stand.at[1], String(meshM)).toBeGreaterThan(0.5);
      expect(stand.groundM ?? null, String(meshM)).toBeNull();
    }
  });

  // Why: a finger that thinks better of it comes back to where it began. An
  // item left cut there stands on the ground without its lower part.
  it("is whole again when the finger comes back to where it began", () => {
    const page = setUp();
    page.page.surfaceAt = floorOf(page, () => 0);
    const root = body(page, "free-model", 1, 0);
    page.take("free-model");
    push(page, CATCH + 80, false);
    expect(cutOf(root)).toBeGreaterThan(0.1);
    page.move(...pair(160, 0, 30));
    expect(cutOf(root)).toBeNull();
  });

  it("is drawn where the tour has it when the page refuses, and cut there", () => {
    const page = setUp();
    page.page.refused = true;
    const root = body(page, "free-model", 1, 0);
    page.page.surfaceAt = floorOf(page, () => 0);
    page.take("free-model");
    push(page, CATCH + 80, false);
    expect(cutOf(root)).toBeGreaterThan(0.1);
    page.up(...pair(160, 0, 30 + CATCH + 80));
    expect(cutOf(root)).toBeNull();
    expect(seen(page, "free-model").y).toBeCloseTo(0, 6);
  });
});

describe("what the creator is told", () => {
  it("is one hint per gesture, until it was used once", () => {
    const page = setUp();
    page.take("free-picture");
    expect(page.text("hint")).toBe(HINT["move"]);
    page.drag([[206, 600]], [[206, 480]], false);
    expect(page.text("hint")).toBe("");
    page.up([206, 480]);
    expect(page.text("hint")).toBe(HINT["turn"]);
    page.twist(60);
    expect(page.text("hint")).toBe(HINT["size"]);
    // A reading sign has no size to change.
    page.take("free-longText");
    expect(page.text("hint")).toBe(HINT["lift"]);
  });
});

describe("the frame times", () => {
  it("of a gesture go into the recording once, with its end", () => {
    const page = setUp();
    page.take("free-model");
    page.drag([[206, 600]], [[206, 480]], false);
    expect(timed(page)).toEqual([]);
    page.up([206, 480]);
    page.frame();
    const [only, ...more] = timed(page);
    expect(more).toEqual([]);
    expect(only!.payload).toMatchObject({
      ...{ kind: "move", medianMs: 16, p95Ms: 16, longestMs: 16 },
      arVisitIndex: 1,
    });
    expect((only!.payload as { frames: number }).frames).toBeGreaterThan(5);
  });

  // Why: a phone can be slower than the fingers. Two gestures in one entry
  // read as one long one.
  it("of two gestures are two entries, also when no frame came between them", () => {
    const page = setUp();
    page.take("free-model");
    page.drag([[206, 600]], [[206, 480]], false);
    page.lift([206, 480]);
    page.down([206, 600]);
    page.slide([206, 560]);
    page.slide([206, 520]);
    page.frame();
    expect(page.fingers().held).toBe(true);
    page.up([206, 520]);
    page.frame();
    expect(timed(page)).toHaveLength(2);
  });
});

describe("the address", () => {
  it("sets the gestures as it does on the page that tries them", () => {
    const page = setUp("?pan=none");
    page.take("free-model");
    page.drag(pair(160), pair(160, 0, -150));
    expect(page.editPose).not.toHaveBeenCalled();
  });
});

describe("the controls", () => {
  it("stand in the session's scene, and go with it", () => {
    const page = setUp();
    const mine = () => page.group.getObjectByName("ar-gestures");
    page.take("free-model");
    expect(mine()?.visible).toBe(true);
    page.store.dispatch(creatorSelectionActions.selected({ id: null }));
    expect(mine()?.visible).toBe(false);
    page.layer.end();
    expect(mine()).toBeUndefined();
  });
});
