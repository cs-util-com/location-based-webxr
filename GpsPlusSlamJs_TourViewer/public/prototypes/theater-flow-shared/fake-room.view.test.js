// Tests for where the phone looks in the fake room: the real room and camera,
// with only the drawing left out, since a test has no graphics card.
import { JSDOM } from "jsdom";
import { Vector3 } from "three";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { EYES, mountRoom } from "./fake-room.js";
import { createTake, takeFrame } from "./fake-takes.js";

const drawing = vi.hoisted(() => ({ frame: null }));
vi.mock("three", async (actual) => ({
  ...(await actual()),
  WebGLRenderer: class {
    setPixelRatio() {}
    setSize() {}
    render() {}
    setAnimationLoop(run) {
      drawing.frame = run;
    }
  },
}));

let window;
beforeEach(() => {
  ({ window } = new JSDOM("<body></body>"));
  window.HTMLElement.prototype.setPointerCapture = () => {};
  vi.stubGlobal("document", window.document);
  vi.stubGlobal("devicePixelRatio", 1);
  vi.stubGlobal("addEventListener", window.addEventListener.bind(window));
});
afterEach(() => vi.unstubAllGlobals());

/** Draws one picture on a screen of this size. */
function draw([width, height]) {
  vi.stubGlobal("innerWidth", width);
  vi.stubGlobal("innerHeight", height);
  drawing.frame();
}
function finger(target, kind, x, y = 300) {
  target.dispatchEvent(new window.PointerEvent(`pointer${kind}`, { pointerId: 1, clientX: x, clientY: y, bubbles: true }));
}
function drag(canvas) {
  finger(canvas, "down", 100);
  finger(canvas, "move", 140);
  finger(canvas, "up", 140);
}

const UPRIGHT = [360, 670];
const SIDEWAYS = [800, 360];
/** It stands on its spot and looks about. */
const jester = takeFrame(createTake({ character: "jester", lengthS: 5, place: { x: 0, z: 0, yaw: 0 } }));
/** How far up the picture the top of its head is: 1 is the upper edge. */
const headTop = ({ camera }) => new Vector3(jester.x, jester.sizeM, jester.z).project(camera).y;
const view = ({ camera }) => [...camera.position.toArray(), camera.rotation.x, camera.rotation.y];

/** A room whose phone reviews the jester, held upright. */
function reviewing(frame = jester) {
  vi.stubGlobal("innerWidth", UPRIGHT[0]);
  vi.stubGlobal("innerHeight", UPRIGHT[1]);
  const room = mountRoom();
  draw(UPRIGHT);
  room.watch(frame);
  draw(UPRIGHT);
  draw(UPRIGHT);
  return room;
}

it.each([[SIDEWAYS], [[915, 412]], [[640, 360]], [[360, 360]]])("shows a reviewed figure whole after the phone is turned to %s", (screen) => {
  // Why this test matters: a person turns the phone to see more, and the
  // distance that fits an upright screen cuts the head off on a low one.
  // Upright again it must fit again, too.
  for (const frame of [jester, { ...jester, id: undefined }]) {
    const room = reviewing(frame);
    const upright = view(room);
    draw(screen);
    expect(headTop(room)).toBeLessThan(1);
    draw(UPRIGHT);
    expect(view(room)).toEqual(upright);
  }
});

it.each([
  ["a drag", ({ canvas }) => drag(canvas)],
  ["a slide on the stop area", (room) => room.look(40, 0)],
  ["a step", ({ canvas }) => canvas.dispatchEvent(new window.WheelEvent("wheel", { deltaY: 100 }))],
  ["an arrow key", () => window.document.body.dispatchEvent(new window.KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }))],
  ["standing up", (room) => room.setEye(EYES.crouch)],
  ["going back to the mark", (room) => room.standAt({ x: 1, z: 1, yaw: 1 })],
])("leaves the phone where %s has put it when the screen turns", (_name, move) => {
  // Why this test matters: once a person looks elsewhere, a view that jumps
  // back to the figure takes the phone out of their hand.
  const room = reviewing();
  const before = view(room);
  move(room);
  draw(UPRIGHT);
  const moved = view(room);
  expect(moved).not.toEqual(before);
  draw(SIDEWAYS);
  expect(view(room)).toEqual(moved);
});

it("turns for a slide as far as for a drag, and no further than up and down", () => {
  // Why this test matters: the stop area covers the lower part of the screen;
  // a look that works differently there cannot be learnt.
  const room = reviewing();
  const [dragged, slid] = [(r) => drag(r.canvas), (r) => r.look(40, 0)].map((move) => {
    room.standAt({ x: 0, z: 2, yaw: 0 });
    move(room);
    draw(UPRIGHT);
    return view(room);
  });
  expect(slid).toEqual(dragged);
  expect(room.phone().yaw).toBeCloseTo(0.2);
  room.look(0, 5000);
  draw(UPRIGHT);
  expect(room.camera.rotation.x).toBeCloseTo(1.3);
});
