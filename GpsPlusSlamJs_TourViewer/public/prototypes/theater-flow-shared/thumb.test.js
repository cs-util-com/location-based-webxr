// Tests for what a finger on the stop area means.
import { JSDOM } from "jsdom";
import { expect, it } from "vitest";

import { onHold } from "./thumb.js";

function area() {
  const { window } = new JSDOM("<button></button>");
  const button = window.document.querySelector("button");
  button.setPointerCapture = () => {};
  const seen = [];
  onHold(button, () => seen.push("down"), () => seen.push("up"), (dx, dy) => seen.push([dx, dy]));
  return {
    seen,
    finger: (kind, clientX, clientY = 0, pointerId = 1) => void button.dispatchEvent(new window.PointerEvent(`pointer${kind}`, { pointerId, clientX, clientY })),
  };
}

it.each([
  ["slow", [120, 140, 141, 145, 200]],
  ["fast", [145, 200]],
  ["in one step", [200]],
  ["to the left", [60, 59, 0]],
])("turns the view by what a slide goes beyond the hold's 40 px: %s", (_name, steps) => {
  // Why this test matters: the area lies over the room and keeps the finger, so
  // the room never sees this drag; and a phone reports a fast finger in few
  // steps, so a view that also turned by the 40 px would jump then.
  const { seen, finger } = area();
  finger("down", 100);
  for (const x of steps) finger("move", x);
  expect(seen.filter((s) => !Array.isArray(s))).toEqual(["down", "up"]);
  const looked = seen.filter(Array.isArray).reduce((sum, [dx]) => sum + dx, 0);
  expect(looked).toBeCloseTo(steps.at(-1) > 100 ? 60 : -60);
});

it("follows a slide step by step, up and down too", () => {
  // Why this test matters: the view has to stay under the finger, also when it
  // turns back; and a finger that rests within 40 px turns nothing.
  const { seen, finger } = area();
  finger("down", 100);
  finger("move", 140);
  expect(seen).toEqual(["down"]);
  finger("move", 130, 40); // 50 px from where it landed, so 10 px beyond
  finger("move", 139, 38);
  finger("move", 79, 38);
  const [first, ...rest] = seen.slice(2);
  expect(first[0]).toBeCloseTo(6);
  expect(first[1]).toBeCloseTo(8);
  expect(rest).toEqual([[9, -2], [-60, 0]]);
});

it.each(["up", "cancel"])("looks no further after the finger's pointer%s", (end) => {
  // Why this test matters: a mouse keeps moving over the area after its button
  // is let go, and would drag the view along.
  const { seen, finger } = area();
  finger("down", 100);
  finger("move", 150);
  finger(end, 150);
  const before = seen.length;
  finger("move", 220);
  expect(seen.length).toBe(before);
});
