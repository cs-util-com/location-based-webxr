import { describe, expect, it } from "vitest";

import { dist, V } from "./geometry";
import { stepFrom } from "./hand";
import { View } from "./view";

// Why these tests matter: the grips lie where the picture shows the person, and
// a drag must not take the person to where text or an edge covers them.

function viewOf(isWide: boolean): View {
  const view = new View();
  const [w, h] = isWide ? [1440, 900] : [390, 388];
  view.resize({ w, h, ratio: 2, isWide }, isWide ? 560 : 390);
  view.pointAt({ x: 43, y: 53.5, w: 33 });
  return view;
}

describe.each([
  ["a phone", false],
  ["a wide screen", true],
])("the view on %s", (_, isWide) => {
  it("finds the place that it draws at a pixel", () => {
    const view = viewOf(isWide);
    const p = V(47, 56);
    expect(dist(view.planAt(...view.at(p)), p)).toBeLessThan(1e-9);
  });

  it("has the middle of the scene in the free part of the stage", () => {
    const view = viewOf(isWide);
    const [x, y] = view.at(V(43, 53.5), 1.2);
    expect(x).toBeCloseTo(view.free.x + view.free.w / 2, 6);
    expect(y).toBeCloseTo(view.free.y + view.free.h / 2, 6);
  });

  it("stops what is dragged out of sight at the edge", () => {
    const view = viewOf(isWide);
    const { free } = view;
    const [x, y] = view.at(view.inside(V(500, -300)));
    expect(x).toBeGreaterThanOrEqual(free.x);
    expect(x).toBeLessThanOrEqual(free.x + free.w);
    expect(y).toBeGreaterThanOrEqual(free.y);
    expect(y).toBeLessThanOrEqual(free.y + free.h);
    const near = V(43, 53);
    expect(dist(view.inside(near), near)).toBeLessThan(1e-9);
  });

  it("draws people larger than the park when the camera is far away", () => {
    const view = viewOf(isWide);
    view.pointAt({ x: 55, y: 47, w: 66 });
    expect(view.enlarged).toBeGreaterThan(1);
  });
});

describe("stepFrom", () => {
  /** The step in pixels, to the right and down. */
  function stepOf(key: string): [number, number] {
    const view = viewOf(false);
    const from = V(45, 55);
    const [a, b] = [view.at(from), view.at(stepFrom(from, { key }) ?? from)];
    return [b[0] - a[0], b[1] - a[1]];
  }

  it("moves straight to each side of the picture", () => {
    expect(stepOf("ArrowLeft")).toEqual([
      expect.closeTo(-stepOf("ArrowRight")[0]),
      expect.closeTo(0),
    ]);
    expect(stepOf("ArrowRight")[0]).toBeGreaterThan(5);
    expect(stepOf("ArrowUp")).toEqual([
      expect.closeTo(0),
      expect.closeTo(-stepOf("ArrowDown")[1]),
    ]);
    expect(stepOf("ArrowDown")[1]).toBeGreaterThan(5);
  });

  it("leaves other keys to the page", () => {
    expect(stepFrom(V(0, 0), { key: "Tab" })).toBeNull();
    expect(stepFrom(V(0, 0), { key: "constructor" })).toBeNull();
  });

  it.each(["altKey", "ctrlKey", "metaKey"])(
    "leaves the browser's shortcuts with %s to it",
    (modifier) => {
      const press = { key: "ArrowLeft", [modifier]: true };
      expect(stepFrom(V(0, 0), press)).toBeNull();
    },
  );
});
