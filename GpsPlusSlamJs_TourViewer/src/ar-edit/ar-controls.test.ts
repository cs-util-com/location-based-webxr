/**
 * Why these tests matter: the ring, the handle and the name are all that tells
 * a person which item is at hand. Drawn at the wrong height, or gone when the
 * item reaches out of the screen, they say that nothing is.
 */
import { Group, Texture, type Object3D } from "three";
import { describe, expect, it } from "vitest";

import { createArControls, type ControlledItem } from "./ar-controls.js";
import type { ArEditKind, ArItemPose } from "./ar-gesture.js";
import { phoneView } from "./ar-test-view.js";
import { projectToScreen } from "./ar-view.js";

const picture = new Texture();
const PICTURES = {
  gizmo: {
    ...{ dot: picture, knob: picture, move: picture },
    ...{ bend: picture, point: picture },
  },
  handle: picture,
};
const POSE: ArItemPose = { x: 0, z: -3, liftM: 0, headingDeg: 0, sizeM: 1.7 };
const item = (
  shown: Partial<ArItemPose> = {},
  changing: ArEditKind | null = null,
  groundY = 0,
): ControlledItem => ({
  stored: POSE,
  shown: { ...POSE, ...shown },
  ...{ changing, groundY, shape: { halfWidthM: 0.34, heightM: 1.7 } },
});
const VIEW = phoneView();
const nobody = (): null => null;

function open() {
  const world = new Group();
  const controls = createArControls(world, PICTURES);
  const shown = (): Object3D[] =>
    world.children.filter((one) => one.visible && one.type !== "Line");
  return { controls, shown };
}

describe("the controls of an item", () => {
  it("lie on the ground it stands on, also under one in the air", () => {
    const { controls } = open();
    controls.layOut(VIEW, item({ liftM: 0.6 }, null, 0.7));
    const { knob, handle } = controls.spots(VIEW);
    const centre = projectToScreen(VIEW, { x: 0, y: 0.7, z: -3 })!;
    // It faces north: the knob is right behind the item.
    expect(knob!.x).toBeCloseTo(centre.x, 6);
    expect(knob!.y).toBeLessThan(centre.y);
    expect(handle!.x).toBeGreaterThan(centre.x + 40);
    expect(controls.targetAt(VIEW, knob!, nobody)).toMatchObject({
      part: "turn",
    });
    expect(controls.targetAt(VIEW, handle!, nobody)).toMatchObject({
      part: "lift",
    });
  });

  it("are nothing without an item and for one behind the viewer", () => {
    const { controls, shown } = open();
    controls.layOut(VIEW, item());
    controls.draw(VIEW);
    expect(shown().length).toBeGreaterThan(4);
    for (const gone of [null, item({ z: 3 })]) {
      controls.layOut(VIEW, gone);
      controls.draw(VIEW);
      expect(shown()).toEqual([]);
      expect(controls.labelAt(VIEW)).toBe(null);
    }
  });

  // Why: a knob on an item that does not turn is a control that does nothing.
  it.each([
    ["turns", "knob"],
    ["sizes", "dot"],
    ["lifts", "handle"],
  ] as const)(
    "leave out what an item without %s has no %s for",
    (can, part) => {
      const { controls } = open();
      controls.layOut(VIEW, item());
      const all = controls.spots(VIEW);
      controls.layOut(VIEW, { ...item(), [can]: false });
      expect(all[part]).not.toBeNull();
      expect({ ...controls.spots(VIEW), [part]: all[part] }).toEqual(all);
      expect(controls.spots(VIEW)[part]).toBeNull();
    },
  );

  it("know from which pose a value changes, until it is told", () => {
    const { controls } = open();
    controls.layOut(VIEW, item());
    expect(controls.from()).toBe(null);
    controls.layOut(VIEW, item({ headingDeg: 20 }, "turn"));
    controls.layOut(VIEW, item({ headingDeg: 50 }, "turn"));
    expect(controls.from()).toEqual(POSE);
    controls.layOut(VIEW, item());
    expect(controls.from()).toBe(null);
  });
});

describe("the place of the name", () => {
  it("is over the item", () => {
    const { controls } = open();
    controls.layOut(VIEW, item());
    const top = projectToScreen(VIEW, { x: 0, y: 1.7, z: -3 })!;
    const at = controls.labelAt(VIEW)!;
    expect(at.x).toBeCloseTo(top.x, 6);
    expect(at.y).toBeLessThan(top.y);
  });

  // Why: right after a take the person stands in the figure. Its feet are
  // under the screen or behind the phone.
  it.each([
    ["reaches over the screen", { z: -0.4 }, 0],
    ["has its feet behind the phone", { z: -0.05 }, -30],
  ])("is on the screen when the item %s", (_, at, pitchDeg) => {
    const view = phoneView({ pitchDeg, eyeM: 1.2 });
    const { controls } = open();
    controls.layOut(view, item(at));
    const { x, y } = controls.labelAt(view)!;
    expect(Math.min(x, view.widthPx - x)).toBeGreaterThan(50);
    expect(Math.min(y, view.heightPx - y)).toBeGreaterThan(50);
  });
});
