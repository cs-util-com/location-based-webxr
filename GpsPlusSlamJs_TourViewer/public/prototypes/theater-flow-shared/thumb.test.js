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

it("gives a finger that slides away to the look, step by step", () => {
  // Why this test matters: the area lies over the room and keeps the finger, so
  // the room never sees this drag; and a view that first jumps by the 40 px
  // that told the slide from a hold loses the figure looked at.
  const { seen, finger } = area();
  finger("down", 100);
  finger("move", 120);
  finger("move", 140);
  expect(seen).toEqual(["down"]);
  finger("move", 141, 5);
  finger("move", 150, 3);
  finger("move", 90, 3);
  expect(seen).toEqual(["down", "up", [1, 5], [9, -2], [-60, 0]]);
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
