// @vitest-environment jsdom
/**
 * Why these tests matter: the line to the ground is the only sign of how high
 * an item hangs and over which spot. And a gesture that ends with "Done" or
 * with the end of AR must not write into the item afterwards.
 */
import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_GESTURE_PARAMS } from "../../ar-edit/ar-gesture";
import * as heightHandle from "../../ar-edit/ar-height-handle";
import {
  createGestureItemsStore,
  itemSelected,
  selectedEdited,
  type GestureItemsStore,
} from "./gesture-items";
import {
  createGestureStage,
  type GestureStage,
  type StageLabel,
} from "./gesture-stage";

// jsdom has no 2D canvas, so what is painted on one is stubbed.
vi.mock("../../editor3d/editor3d-gizmo", async (original) => {
  const texture = new THREE.Texture();
  return {
    ...(await original<object>()),
    drawGizmoPictures: () => ({
      dot: texture,
      knob: texture,
      move: texture,
      bend: texture,
      point: texture,
    }),
  };
});
vi.mock("../../ar-edit/ar-height-handle", async (original) => {
  const real = await original<typeof heightHandle>();
  return {
    ...real,
    drawHandlePicture: () => new THREE.Texture(),
    createHeightHandle: vi.fn(real.createHeightHandle),
  };
});
vi.mock("./gesture-bodies", () => ({
  gestureBody: () => ({
    body: new THREE.Mesh(
      new THREE.BoxGeometry(),
      new THREE.MeshBasicMaterial(),
    ),
    halfWidth: 0.35,
    height: 1,
  }),
}));

type At = readonly [x: number, y: number];

let root: HTMLElement;
let store: GestureItemsStore;
let stage: GestureStage;
let label: StageLabel | null;
let camera: THREE.PerspectiveCamera;

const line = () => {
  const made = vi.mocked(heightHandle.createHeightHandle).mock.results[0]!;
  return (made.value as ReturnType<typeof heightHandle.createHeightHandle>)
    .parts;
};
const fire = (type: string, id: number, [x, y]: At): void => {
  const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y });
  Object.defineProperty(event, "pointerId", { value: id });
  root.dispatchEvent(event);
};
const down = (...at: At[]) => at.forEach((p, id) => fire("pointerdown", id, p));
const move = (...at: At[]): void => {
  at.forEach((p, id) => fire("pointermove", id, p));
  stage.frame(camera);
};
const up = (...at: At[]) => at.forEach((p, id) => fire("pointerup", id, p));

beforeEach(() => {
  root = document.createElement("div");
  document.body.replaceChildren(root);
  Object.defineProperties(root, {
    clientWidth: { value: 412 },
    clientHeight: { value: 915 },
  });
  store = createGestureItemsStore();
  label = null;
  stage = createGestureStage({
    store,
    params: DEFAULT_GESTURE_PARAMS,
    root,
    showLabel: (l) => (label = l),
  });
  camera = new THREE.PerspectiveCamera(62, 412 / 915, 0.05, 200);
  camera.position.y = 1.6;
  camera.rotation.x = -0.35;
  camera.updateMatrixWorld();
  stage.place(new THREE.Vector3(), 0);
  store.dispatch(itemSelected("model"));
  store.dispatch(selectedEdited({ kind: "lift", liftM: 0.5 }));
  stage.frame(camera);
});
afterEach(() => vi.clearAllMocks());

describe("an item in the air", () => {
  it("shows its height with the arrow while nothing changes", () => {
    expect(line().line.visible).toBe(true);
    expect(line().arrow.visible).toBe(true);
  });

  it.each([
    { name: "moved", from: [[60, 800]], to: [[90, 760]], shows: / m$/ },
    {
      name: "turned",
      from: [
        [100, 760],
        [300, 760],
      ],
      to: [
        [120, 690],
        [280, 830],
      ],
      shows: /°$/,
    },
    {
      name: "sized",
      from: [
        [150, 760],
        [250, 760],
      ],
      to: [
        [100, 760],
        [300, 760],
      ],
      shows: / m$/,
    },
  ] as const)(
    "keeps the line to the ground while it is $name, without the arrow",
    ({ from, to, shows }) => {
      down(...from);
      move(...to);
      expect(label?.text).toMatch(shows);
      expect(line().line.visible).toBe(true);
      expect(line().line.scale.y).toBeCloseTo(0.5);
      expect(line().arrow.visible).toBe(false);
    },
  );
});

describe("letting go in the middle of a gesture", () => {
  it("takes the gesture back, and the finger writes nothing when it lifts", () => {
    const before = store.getState().poses;
    down([60, 800]);
    move([90, 740]);
    const shown = label;
    move([90, 640]);
    expect(label).not.toEqual(shown);
    stage.letGo();
    stage.frame(camera);
    expect(store.getState()).toEqual({ poses: before, selected: null });
    expect(label).toBeNull();
    expect(line().line.visible).toBe(false);
    move([120, 600]);
    // The same finger, still down, holds nothing that is selected next either.
    store.dispatch(itemSelected("model"));
    move([200, 500]);
    expect(label).toBeNull();
    up([200, 500]);
    expect(store.getState()).toEqual({ poses: before, selected: "model" });
  });
});

describe("dispose", () => {
  it("reads no finger any more and hides the value", () => {
    const before = store.getState();
    down([60, 800]);
    move([90, 740]);
    move([90, 640]);
    stage.dispose();
    expect(label).toBeNull();
    up([90, 640]);
    down([60, 800]);
    up([200, 300]);
    expect(store.getState()).toBe(before);
    expect(line().line.parent).toBeNull();
  });
});
