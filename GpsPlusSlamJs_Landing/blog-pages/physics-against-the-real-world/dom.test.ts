import { describe, expect, it, vi } from "vitest";

import { onDrag } from "./dom";

// Why these tests matter: a drag that starts with the right button never gets
// its end, because the browser's menu swallows it. The scene would then follow
// the mouse for ever.

/** A canvas that only knows events and pointer capture. */
function fakeCanvas() {
  const target = new EventTarget();
  const setPointerCapture = vi.fn();
  const canvas = Object.assign(target, { setPointerCapture });
  const send = (type: string, more: object): void => {
    const event = { pointerId: 1, button: 0, clientX: 0, ...more };
    canvas.dispatchEvent(Object.assign(new Event(type), event));
  };
  return { canvas, send, setPointerCapture };
}

/** Everything the scene is told. */
function watched() {
  const { canvas, send, setPointerCapture } = fakeCanvas();
  const told: (number | "start")[] = [];
  onDrag(
    canvas as unknown as HTMLCanvasElement,
    () => told.push("start"),
    (dx) => told.push(dx),
  );
  return { send, told, setPointerCapture };
}

describe("onDrag", () => {
  it("tells how far the pointer has gone, until it is let go", () => {
    const { send, told, setPointerCapture } = watched();
    send("pointermove", { clientX: 5 });
    send("pointerdown", { clientX: 10 });
    send("pointermove", { clientX: 25 });
    send("pointermove", { clientX: 4 });
    send("pointerup", { clientX: 4 });
    send("pointermove", { clientX: 90 });
    expect(told).toEqual(["start", 15, -6]);
    // So the end also arrives when the pointer leaves the canvas.
    expect(setPointerCapture).toHaveBeenCalledWith(1);
  });

  it("does not start with another button", () => {
    const { send, told } = watched();
    send("pointerdown", { button: 2 });
    send("pointermove", { clientX: 25 });
    expect(told).toEqual([]);
  });

  it("ends when the browser takes the finger to scroll", () => {
    const { send, told } = watched();
    send("pointerdown", {});
    send("pointercancel", {});
    send("pointermove", { clientX: 25 });
    expect(told).toEqual(["start"]);
  });

  it("follows the first finger only", () => {
    const { send, told } = watched();
    send("pointerdown", { clientX: 10 });
    send("pointerdown", { pointerId: 2, clientX: 200 });
    send("pointermove", { pointerId: 2, clientX: 220 });
    send("pointerup", { pointerId: 2 });
    send("pointermove", { clientX: 12 });
    expect(told).toEqual(["start", 2]);
  });
});
