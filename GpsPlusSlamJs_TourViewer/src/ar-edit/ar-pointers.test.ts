// @vitest-environment jsdom
/**
 * Why these tests matter: a phone tells each finger's move on its own. Told on
 * like that, two fingers that slide side by side look like a pinch for one
 * event, and an item that should rise changes its size. A finger that is
 * forgotten or never let go leaves the item stuck to the next touch.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { GestureEvent, TouchTarget } from "./ar-gesture.js";
import { listenToFingers, type GestureInput } from "./ar-pointers.js";

const ON: TouchTarget = { part: null, itemId: "model" };
let root: HTMLElement;
let sent: GestureEvent[];
let input: GestureInput;

const fire = (
  type: string,
  id: number,
  at: readonly [number, number] = [0, 0],
  on: Element = root,
  isPrimary = false,
): void => {
  const event = new MouseEvent(type, {
    bubbles: true,
    clientX: at[0],
    clientY: at[1],
  });
  Object.defineProperty(event, "pointerId", { value: id });
  Object.defineProperty(event, "isPrimary", { value: isPrimary });
  on.dispatchEvent(event);
};
const kinds = (): string[] => sent.map((e) => e.kind);

beforeEach(() => {
  document.body.innerHTML = `<div id="root"><button>Done</button></div>`;
  root = document.getElementById("root")!;
  sent = [];
  input = listenToFingers({
    root,
    targetAt: () => ON,
    send: (e) => sent.push(e),
  });
});
afterEach(() => input.dispose());

describe("listenToFingers", () => {
  it("tells the moves of two fingers in one event per frame, each at its last place", () => {
    fire("pointerdown", 1, [10, 10]);
    fire("pointerdown", 2, [90, 10]);
    fire("pointermove", 1, [10, 20]);
    fire("pointermove", 1, [10, 30]);
    fire("pointermove", 2, [90, 30]);
    expect(kinds()).toEqual(["down", "down"]);
    input.flush();
    input.flush();
    expect(sent.slice(2)).toEqual([
      {
        kind: "move",
        touches: [
          { id: 1, x: 10, y: 30 },
          { id: 2, x: 90, y: 30 },
        ],
      },
    ]);
  });

  it("tells the last way before a finger lands or lifts", () => {
    fire("pointerdown", 1, [10, 10]);
    fire("pointermove", 1, [40, 10]);
    fire("pointerdown", 2, [90, 10]);
    fire("pointerup", 1, [50, 10]);
    expect(kinds()).toEqual(["down", "move", "down", "move", "up"]);
    expect(sent[3]).toMatchObject({ touches: [{ id: 1, x: 50, y: 10 }] });
  });

  it("drops the way of a finger the browser takes away", () => {
    fire("pointerdown", 1, [10, 10]);
    fire("pointermove", 1, [400, 10]);
    fire("pointercancel", 1);
    expect(kinds()).toEqual(["down", "cancel"]);
  });

  // Why this test matters: a browser that takes the fingers without a word
  // leaves them down for good, and every later one is a second or third
  // finger that means nothing.
  it("begins anew with the first finger on an empty screen", () => {
    fire("pointerdown", 1, [10, 10]);
    fire("pointerdown", 2, [90, 10]);
    fire("pointermove", 2, [99, 10]);
    fire("pointerdown", 3, [50, 50], root, true);
    // Taken back, as whatever else a browser breaks off.
    const gone = ["cancel", "cancel"];
    expect(kinds()).toEqual(["down", "down", "move", ...gone, "down"]);
    expect(sent[3]).toMatchObject({ id: 1 });
    expect(sent[4]).toMatchObject({ id: 2 });
    fire("pointerup", 2);
    expect(kinds()).toHaveLength(6);
  });

  it("leaves a button its press, and ignores a pointer that never landed", () => {
    fire("pointerdown", 1, [5, 5], root.querySelector("button")!);
    fire("pointermove", 1, [9, 9]);
    fire("pointerup", 1);
    input.flush();
    expect(sent).toEqual([]);
  });

  it("listens to nothing once it is disposed", () => {
    input.dispose();
    fire("pointerdown", 1);
    fire("pointerup", 1);
    expect(sent).toEqual([]);
  });
});
