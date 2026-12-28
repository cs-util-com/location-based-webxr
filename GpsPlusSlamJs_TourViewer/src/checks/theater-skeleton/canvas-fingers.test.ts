/**
 * Why these tests matter: a finger that pans when it should move a point is a
 * nuisance, but one that moves a point when it should pan spoils the skeleton
 * without anybody seeing it.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { createCanvasFingers } from "./canvas-fingers";
import type { Place } from "./canvas-view";

let told: string[] = [];
const say = (what: string, { x, y }: Place) => told.push(`${what} ${x},${y}`);
/** A point at 100, 100, and a line at 300 that can only be tapped. */
const fingers = () =>
  createCanvasFingers<"point" | "line">({
    hitAt: ({ x, y }) =>
      Math.hypot(x - 100, y - 100) < 28 ? "point" : x === 300 ? "line" : null,
    canDrag: (hit) => hit === "point",
    drag: (hit, by) => say(`drag ${hit}`, by),
    dragEnd: (hit) => told.push(`left ${hit}`),
    pan: (by) => say("pan", by),
    pinch: ([a, b], [c, d]) =>
      told.push(`pinch ${Math.abs(a.x - b.x)}>${Math.abs(c.x - d.x)}`),
    tap: (hit) => told.push(`tap ${hit ?? "ground"}`),
  });
beforeEach(() => void (told = []));

describe("one finger", () => {
  it("moves a point by all of its way, also that before it was a drag", () => {
    const canvas = fingers();
    canvas.down(1, { x: 110, y: 95 }, true);
    canvas.move(1, { x: 115, y: 95 });
    expect(told).toEqual([]);
    canvas.move(1, { x: 130, y: 95 });
    canvas.up(1);
    expect(told).toEqual(["drag point 20,0", "left point"]);
  });

  it("pans beside all points, and on what can only be tapped", () => {
    for (const x of [140, 300]) {
      told = [];
      const canvas = fingers();
      canvas.down(1, { x, y: 100 }, true);
      canvas.move(1, { x: x + 20, y: 100 });
      canvas.move(1, { x: x + 25, y: 100 });
      canvas.up(1);
      expect(told).toEqual(["pan 20,0", "pan 5,0"]);
    }
  });

  it("taps when it stays", () => {
    const canvas = fingers();
    for (const x of [100, 300, 200]) {
      canvas.down(1, { x, y: 100 }, true);
      canvas.move(1, { x: x + 3, y: 100 });
      canvas.up(1);
    }
    expect(told).toEqual(["tap point", "tap line", "tap ground"]);
  });
});

describe("a second finger", () => {
  // The point stays where it was seen last: a jump back would look like a
  // fault, and one step back brings it there.
  it("ends the drag where it is, and zooms from then on", () => {
    const canvas = fingers();
    canvas.down(1, { x: 100, y: 100 }, true);
    canvas.move(1, { x: 120, y: 100 });
    canvas.down(2, { x: 200, y: 100 }, true);
    canvas.move(1, { x: 60, y: 100 });
    canvas.move(2, { x: 240, y: 100 });
    canvas.up(2);
    canvas.move(1, { x: 70, y: 100 });
    canvas.up(1);
    expect(told).toEqual([
      ...["drag point 20,0", "left point"],
      ...["pinch 80>140", "pinch 140>180", "pan 10,0"],
    ]);
  });

  it("does not tap, and a third one does nothing", () => {
    const canvas = fingers();
    canvas.down(1, { x: 100, y: 100 }, true);
    canvas.down(2, { x: 200, y: 100 }, true);
    canvas.down(3, { x: 100, y: 100 }, true);
    canvas.move(3, { x: 150, y: 100 });
    for (const id of [1, 2, 3]) canvas.up(id);
    expect(told).toEqual([]);
  });
});

// A step back while a finger holds a point: the next move of that finger must
// not take hold of it again.
it("lets go of what is dragged when told to, and pans from then on", () => {
  const canvas = fingers();
  canvas.down(1, { x: 100, y: 100 }, true);
  canvas.move(1, { x: 120, y: 100 });
  canvas.letGo();
  canvas.move(1, { x: 130, y: 100 });
  canvas.up(1);
  expect(told).toEqual(["drag point 20,0", "left point", "pan 10,0"]);
});
