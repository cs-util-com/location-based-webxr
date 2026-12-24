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
const finger = (type: string, x = 0, pointerId = 1): void =>
  void area.dispatchEvent(
    Object.assign(new MouseEvent(type, { clientX: x, cancelable: true }), {
      pointerId,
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

  it("can be a key that is held", () => {
    key("keydown", { key: " " });
    key("keydown", { key: " ", repeat: true });
    key("keyup", { key: " " });
    key("keydown", { key: "a" });
    expect(steps).toEqual(["down", "up"]);
  });
});
