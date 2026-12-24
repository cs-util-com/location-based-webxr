// @vitest-environment jsdom
/**
 * Why these tests matter: a hold ends the take. One that is seen where none
 * is cuts a play short that nobody can act the same way again.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { onHold } from "./hold-area";

let area: HTMLButtonElement;
let steps: string[];
beforeEach(() => {
  area = document.createElement("button");
  area.setPointerCapture = vi.fn();
  steps = [];
  onHold(
    area,
    () => steps.push("down"),
    () => steps.push("up"),
  );
});
const finger = (type: string, x = 0, pointerId = 1, isPrimary = false): void =>
  void area.dispatchEvent(
    Object.assign(new MouseEvent(type, { clientX: x, cancelable: true }), {
      pointerId,
      isPrimary,
    }),
  );
const key = (type: string, init: KeyboardEventInit): void =>
  void area.dispatchEvent(new KeyboardEvent(type, init));

describe("a finger on the hold area", () => {
  it.each(["pointerup", "pointercancel"])("holds until %s", (end) => {
    finger("pointerdown");
    finger("pointermove", 30);
    expect(steps).toEqual(["down"]);
    finger(end);
    expect(steps).toEqual(["down", "up"]);
  });

  it("does not hold once it slides away, and says so once", () => {
    finger("pointerdown");
    finger("pointermove", 41);
    expect(steps).toEqual(["down", "up"]);
    finger("pointermove", 60);
    finger("pointerup");
    expect(steps).toEqual(["down", "up"]);
  });

  it("does not count a finger that landed elsewhere", () => {
    finger("pointermove", 90);
    finger("pointerup");
    expect(steps).toEqual([]);
  });

  it("holds on while another one touches and lifts", () => {
    // Why this test matters: a hand around a phone touches the screen with
    // more than the thumb.
    finger("pointerdown", 0, 1);
    finger("pointerdown", 0, 2);
    finger("pointermove", 90, 2);
    finger("pointerdown", 0, 3);
    finger("pointerup", 0, 3);
    expect(steps).toEqual(["down"]);
    finger("pointerup", 0, 1);
    expect(steps).toEqual(["down", "up"]);
  });

  it("begins its own hold when the one before it lifts", () => {
    // Why this test matters: two short touches that overlap are no long one,
    // and the thumb that still rests must not be forgotten.
    finger("pointerdown", 0, 1);
    finger("pointerdown", 0, 2);
    finger("pointerup", 0, 1);
    expect(steps).toEqual(["down", "up", "down"]);
    finger("pointerup", 0, 2);
    expect(steps).toEqual(["down", "up", "down", "up"]);
  });

  it("does not wait for one that went without a word", () => {
    // Why this test matters: a finger that is remembered for ever would keep
    // every later one from ending a take.
    finger("pointerdown", 0, 1, true);
    finger("pointerdown", 0, 2);
    finger("pointerdown", 0, 3, true);
    expect(steps).toEqual(["down", "up", "down"]);
    finger("lostpointercapture", 0, 3);
    expect(steps).toEqual(["down", "up", "down", "up"]);
    finger("pointerdown", 0, 4);
    expect(steps).toEqual(["down", "up", "down", "up", "down"]);
  });

  it("can be a key that is held", () => {
    key("keydown", { key: " " });
    key("keydown", { key: " ", repeat: true });
    key("keyup", { key: " " });
    key("keydown", { key: "a" });
    expect(steps).toEqual(["down", "up"]);
  });
});
