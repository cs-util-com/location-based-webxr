/**
 * Why these tests matter: from eye height the ring is a flat ellipse, ten
 * metres away about as tall as a fingertip. A knob drawn onto a dot turns the
 * item when the person meant to size it, and a handle that covers the knob
 * lifts it.
 */
import fc from "fast-check";
import { uniformIn } from "gps-plus-slam-app-framework/test-utils/uniform-arbitrary";
import { describe, expect, it } from "vitest";

import type { ArItemPose } from "./ar-gesture.js";
import { AR_PARTS, arParts, handleSpot, touchTargetAt } from "./ar-parts.js";
import { phoneView, type PhoneStand } from "./ar-test-view.js";
import { metresPerPxAt, projectToScreen, type ArView } from "./ar-view.js";

/** The page's three distances, with the size of what stands there. */
const PLACES = [
  { at: 2.5, sizeM: 0.8 },
  { at: 6, sizeM: 1.4 },
  { at: 10, sizeM: 1 },
] as const;

const pose = (
  at: number,
  sizeM: number,
  over: Partial<ArItemPose> = {},
): ArItemPose => ({ x: 0, z: -at, liftM: 0, headingDeg: 0, sizeM, ...over });
const shape = (sizeM: number) => ({
  halfWidthM: sizeM / 3,
  heightM: sizeM,
});
const partsOf = (view: ArView, p: ArItemPose) =>
  arParts({
    view,
    groundY: 0,
    pose: p,
    shape: shape(p.sizeM),
    turns: true,
  })!;
/** The phone looks at the item from `at` metres away. */
const facing = (at: number, over: PhoneStand = {}) =>
  phoneView({
    pitchDeg: (Math.atan2(1.2, at) * 180) / Math.PI,
    ...over,
  });
const drawn = (view: ArView, spot: { x: number; z: number }) =>
  projectToScreen(view, { ...spot, y: 0 })!;
const apart = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y);

describe("a ring about as high as the eye", () => {
  // Why: a figure on a cupboard. Its ring is a line there, on which the
  // breadth of a finger is a turn halfway round.
  it.each([
    [1.4, 0],
    [1.6, 0],
    [1.8, 0],
    [1.1, 2],
    [2.1, 2],
  ])("at %f m has knob and dots only where they can be held", (y, least) => {
    const { layout, handle } = arParts({
      view: phoneView({ pitchDeg: 0 }),
      groundY: y,
      pose: pose(3, 0.5),
      shape: shape(0.5),
      turns: true,
    })!;
    expect(layout.knob !== null).toBe(least > 0);
    expect(Math.min(2, layout.dots.length)).toBe(least);
    expect(handle).not.toBeNull();
  });
});

describe.each(PLACES)("the ring $at m away", ({ at, sizeM }) => {
  const view = facing(at);

  it("keeps the knob a grip away from every dot, whichever way the item faces", () => {
    for (let headingDeg = 0; headingDeg < 360; headingDeg += 3) {
      const { layout } = partsOf(view, pose(at, sizeM, { headingDeg }));
      const knob = drawn(view, layout.knob!);
      expect(layout.dots.length).toBeGreaterThanOrEqual(2);
      for (const dot of layout.dots) {
        expect(apart(drawn(view, dot), knob)).toBeGreaterThanOrEqual(48);
      }
    }
  });

  it("has all its parts on the screen", () => {
    for (let headingDeg = 0; headingDeg < 360; headingDeg += 15) {
      const { layout } = partsOf(view, pose(at, sizeM, { headingDeg }));
      for (const spot of [layout.knob!, ...layout.dots]) {
        const p = drawn(view, spot);
        expect(p.x).toBeGreaterThan(20);
        expect(p.x).toBeLessThan(392);
        expect(p.y).toBeGreaterThan(20);
        expect(p.y).toBeLessThan(895);
      }
    }
  });

  it("gives the finger what is drawn under it", () => {
    for (let headingDeg = 0; headingDeg < 360; headingDeg += 15) {
      const parts = partsOf(view, pose(at, sizeM, { headingDeg }));
      const target = (p: { x: number; y: number }) =>
        touchTargetAt(view, parts, p, () => "seen");
      const knob = drawn(view, parts.layout.knob!);
      expect(target({ x: knob.x + 23, y: knob.y })).toEqual({
        part: "turn",
        grip: parts.layout.knob,
      });
      const dot = parts.layout.dots[0]!;
      const at0 = drawn(view, dot);
      const found = target(at0);
      expect(found.part).toBe("size");
      const handle = projectToScreen(view, handleSpot(view, parts)!)!;
      expect(target(handle)).toEqual({ part: "lift", grip: { x: 0, z: -at } });
    }
  });
});

// Ten metres away a knob that points at the viewer or away reaches over the
// middle of the flat ring; nearer it never does.
it("leaves the middle of the ring to the item", () => {
  for (const { at, sizeM } of PLACES.slice(0, 2)) {
    const view = facing(at);
    for (let headingDeg = 0; headingDeg < 360; headingDeg += 15) {
      const parts = partsOf(view, pose(at, sizeM, { headingDeg }));
      const centre = drawn(view, { x: 0, z: -at });
      expect(touchTargetAt(view, parts, centre, () => "seen")).toEqual({
        part: null,
        itemId: "seen",
      });
    }
  }
});

it("keeps the dots of an item larger than the screen in reach", () => {
  const view = facing(2.5);
  const { layout, ringM } = partsOf(view, pose(2.5, 3));
  const metresPerPx = metresPerPxAt(view, { x: 0, y: 0, z: -2.5 })!;
  expect(ringM / metresPerPx).toBeCloseTo(150, 6);
  for (const dot of layout.dots) {
    expect(drawn(view, dot).x).toBeGreaterThan(20);
    expect(drawn(view, dot).x).toBeLessThan(392);
  }
});

describe("the height handle", () => {
  it("never covers the knob, from any side, distance and height, lifted or not", () => {
    fc.assert(
      fc.property(
        // Farther away the ring is too flat for a knob.
        uniformIn(1.2, 12.9),
        uniformIn(0.2, 3),
        uniformIn(0, 360),
        uniformIn(0, 2.5),
        uniformIn(1.3, 1.9),
        uniformIn(-15, 15),
        uniformIn(-8, 8),
        (at, sizeM, headingDeg, liftM, eyeM, yaw, roll) => {
          const view = facing(at, { eyeM, headingDeg: yaw, rollDeg: roll });
          const parts = partsOf(view, pose(at, sizeM, { headingDeg, liftM }));
          const knob = drawn(view, parts.layout.knob!);
          const spot = handleSpot(view, parts);
          fc.pre(spot !== null);
          const handle = projectToScreen(view, spot)!;
          const clear =
            Math.abs(handle.x - knob.x) >= 24 + AR_PARTS.handleWidthPx / 2 ||
            Math.abs(handle.y - knob.y) >= 24 + AR_PARTS.handleHeightPx / 2;
          expect(clear).toBe(true);
        },
      ),
    );
  });

  it("stands beside the item, on the other side where the screen ends", () => {
    const p = pose(6, 1.4);
    const right = partsOf(facing(6), p).handle!;
    expect(right.side).toBe(1);
    expect(right.dx).toBeGreaterThan(44);
    const atTheEdge = partsOf(facing(6, { headingDeg: -12 }), p).handle!;
    expect(atTheEdge.side).toBe(-1);
    expect(atTheEdge.dx).toBeLessThan(-44);
  });

  it("stays on its side while there is room, so that it does not flicker", () => {
    const parts = arParts({
      view: facing(6),
      groundY: 0,
      pose: pose(6, 1.4),
      shape: shape(1.4),
      turns: true,
      side: -1,
    })!;
    expect(parts.handle?.side).toBe(-1);
  });

  // A handle left at the screen's edge would lift an item nobody sees.
  it("is there only while the item is on the screen, and then all of it", () => {
    const seen = { on: 0, off: 0 };
    for (const [at, sizeM, liftM] of [
      [2.5, 0.8, 0],
      [2.5, 3, 0],
      [6, 1.4, 0],
      [6, 1.4, 2.5],
      [10, 1, 0],
    ] as const) {
      for (let headingDeg = -40; headingDeg <= 40; headingDeg += 1) {
        const view = facing(at, { headingDeg });
        const parts = partsOf(view, pose(at, sizeM, { liftM }));
        const base = projectToScreen(view, parts.base)!;
        const perM = 1 / metresPerPxAt(view, { x: 0, y: 0, z: -at })!;
        const half = (sizeM / 3) * perM;
        const on = base.x + half > 0 && base.x - half < 412;
        const spot = handleSpot(view, parts);
        expect(spot !== null, `${at} m, ${headingDeg} degrees`).toBe(on);
        seen[on ? "on" : "off"] += 1;
        if (spot === null) continue;
        const { x } = projectToScreen(view, spot)!;
        expect(x).toBeGreaterThanOrEqual(AR_PARTS.handleWidthPx / 2);
        expect(x).toBeLessThanOrEqual(412 - AR_PARTS.handleWidthPx / 2);
      }
    }
    expect(Math.min(seen.on, seen.off)).toBeGreaterThan(50);
  });

  it("leaves the screen's edge to the scene when the item is above, below or beside it", () => {
    for (const over of [
      { headingDeg: 40 },
      { headingDeg: -40 },
      { pitchDeg: 75 },
      { pitchDeg: -35 },
    ]) {
      const view = facing(6, over);
      const parts = partsOf(view, pose(6, 1.4));
      expect(handleSpot(view, parts)).toBeNull();
      for (const x of [10, 24, 206, 388, 402]) {
        for (let y = 5; y < 915; y += 20) {
          expect(touchTargetAt(view, parts, { x, y }, () => null)).toEqual({
            part: null,
            itemId: null,
          });
        }
      }
    }
  });

  it("goes as far on the screen as the item it lifts", () => {
    const view = facing(4);
    const place = (liftM: number) => {
      const parts = partsOf(view, pose(4, 1, { liftM }));
      return {
        handle: projectToScreen(view, handleSpot(view, parts)!)!,
        base: projectToScreen(view, parts.base)!,
      };
    };
    const low = place(0);
    const high = place(0.8);
    expect(high.handle.y - low.handle.y).toBeCloseTo(
      high.base.y - low.base.y,
      6,
    );
  });
});

describe("an item that lacks a part", () => {
  // Why: a part that is there and does nothing reads as a broken phone, and
  // a finger that meets it does not move the item.
  const at = 2.5;
  const view = facing(at);
  const input = {
    view,
    groundY: 0,
    pose: pose(at, 0.8, { headingDeg: 40 }),
    shape: shape(0.8),
    turns: true,
  };
  const all = arParts(input)!;
  const target = (parts: typeof all, p: { x: number; y: number }) =>
    touchTargetAt(view, parts, p, () => "it");

  it("has no dots where it has no size, and a finger there is on the item", () => {
    const parts = arParts({ ...input, sizes: false })!;
    expect(parts.layout.dots).toEqual([]);
    expect(parts.layout.knob).toEqual(all.layout.knob);
    expect(parts.handle).toEqual(all.handle);
    const dot = drawn(view, all.layout.dots[0]!);
    expect(target(all, dot).part).toBe("size");
    expect(target(parts, dot)).toEqual({ part: null, itemId: "it" });
  });

  it("has no height handle where it does not lift, not even one kept from before", () => {
    const parts = arParts({ ...input, lifts: false, keepHandle: all.handle })!;
    expect(parts.handle).toBeNull();
    expect(parts.layout).toEqual(all.layout);
    const on = projectToScreen(view, handleSpot(view, all)!)!;
    expect(target(all, on).part).toBe("lift");
    expect(target(parts, on)).toEqual({ part: null, itemId: "it" });
    expect(handleSpot(view, parts)).toBeNull();
  });
});

describe("while a value changes", () => {
  const view = facing(2.5);
  const held = (kind: "move" | "turn" | "size" | "lift", sizeM = 0.8) =>
    arParts({
      view,
      groundY: 0,
      pose: pose(2.5, sizeM),
      shape: shape(sizeM),
      turns: true,
      held: { kind, ringM: 0.5, sizeM: 0.8 },
    })!;

  it("shows only the part that sets it", () => {
    expect(held("turn").layout).toMatchObject({ dots: [] });
    expect(held("turn").layout.knob).not.toBeNull();
    expect(held("size").layout.dots).toHaveLength(4);
    expect(held("size").layout.knob).toBeNull();
    expect(held("move").layout).toMatchObject({ dots: [], knob: null });
  });

  it("lets the ring grow with the size, so that a dot stays under the finger", () => {
    expect(held("size", 1.6).ringM).toBeCloseTo(1);
    expect(held("size", 0.1).ringM).toBeCloseTo(0.0625);
  });
});

it("has no controls for an item behind the viewer, and everything is the scene", () => {
  const view = phoneView();
  const parts = arParts({
    view,
    groundY: 0,
    pose: pose(-5, 1),
    shape: shape(1),
    turns: true,
  });
  expect(parts).toBeNull();
  expect(touchTargetAt(view, parts, { x: 200, y: 500 }, () => null)).toEqual({
    part: null,
    itemId: null,
  });
});
