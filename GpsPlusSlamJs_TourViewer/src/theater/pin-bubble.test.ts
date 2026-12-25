// @vitest-environment jsdom
/**
 * Why these tests matter: the bubble is the only place where a pin is
 * changed besides the figure itself. A knob that is made anew under the
 * finger, or a chip that does another thing than it says, changes the scene.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createBubble, type BubbleAsks } from "./pin-bubble";
import type { BubbleView } from "./pin-view";

const asks = {
  pinHere: vi.fn<BubbleAsks["pinHere"]>(),
  ask: vi.fn<BubbleAsks["ask"]>(),
  lookAt: vi.fn<BubbleAsks["lookAt"]>(),
  remove: vi.fn<BubbleAsks["remove"]>(),
  knob: vi.fn<BubbleAsks["knob"]>(),
  tilt: vi.fn<BubbleAsks["tilt"]>(),
  tilted: vi.fn<BubbleAsks["tilted"]>(),
  cancel: vi.fn<BubbleAsks["cancel"]>(),
};
let root: HTMLElement;
let bubble: ReturnType<typeof createBubble>;
const buttons = () => [...root.querySelectorAll("button")];
const labels = () => buttons().map((b) => b.textContent);
const press = (label: string) =>
  buttons()
    .find((b) => b.textContent === label)!
    .click();
const PIN: BubbleView & { readonly is: "pin" } = {
  ...{ is: "pin", looksAt: null, canLook: true, isTilted: false },
};

beforeEach(() => {
  vi.clearAllMocks();
  asks.knob.mockReturnValue({ x: 0.5, y: -1 });
  root = document.createElement("div");
  HTMLElement.prototype.setPointerCapture = vi.fn();
  bubble = createBubble(root, asks);
});

describe("the bubble at the play head", () => {
  it("offers only to pin where there is no pin, and is gone without one", () => {
    bubble.render({ is: "free" });
    expect(root.hidden).toBe(false);
    expect(labels()).toEqual(["Pin here"]);
    press("Pin here");
    expect(asks.pinHere).toHaveBeenCalledOnce();
    bubble.render(null);
    expect(root.hidden).toBe(true);
  });

  it("asks at a pin whom to look at and how to hold the head", () => {
    bubble.render(PIN);
    expect(labels()).toEqual(["Look at", "Tilt head", "Remove"]);
    press("Look at");
    expect(asks.ask).toHaveBeenLastCalledWith("look");
    press("Tilt head");
    expect(asks.ask).toHaveBeenLastCalledWith("tilt");
    press("Remove");
    expect(asks.remove).toHaveBeenCalledOnce();
    bubble.render({ ...PIN, canLook: false });
    expect(labels()).toEqual(["Tilt head", "Remove"]);
  });

  it("says who is looked at, and a tap on that ends it", () => {
    bubble.render({ ...PIN, looksAt: "Jester", isTilted: true });
    const pressed = () => buttons().map((b) => b.getAttribute("aria-pressed"));
    expect(labels()[0]).toBe("At Jester");
    expect(pressed()).toEqual(["true", "true", null]);
    press("At Jester");
    expect(asks.lookAt).toHaveBeenLastCalledWith(null);
    expect(asks.ask).not.toHaveBeenCalled();
  });

  it("takes the answer by name as well as by a touch in the room", () => {
    const others = [
      { actorId: "a", name: "Jester" },
      { actorId: "b", name: "Squirrel" },
    ];
    bubble.render({ is: "look", name: "King", others });
    expect(root.textContent).toContain("Tap who the King should look at.");
    expect(labels()).toEqual(["Jester", "Squirrel", "Cancel"]);
    press("Squirrel");
    expect(asks.lookAt).toHaveBeenLastCalledWith("b");
    press("Cancel");
    expect(asks.ask).toHaveBeenLastCalledWith(null);
  });

  it("stands above the play head, and stays on the screen", () => {
    bubble.render(PIN);
    vi.spyOn(root, "offsetWidth", "get").mockReturnValue(200);
    vi.spyOn(
      root.ownerDocument.documentElement,
      "clientWidth",
      "get",
    ).mockReturnValue(400);
    const at = (x: number) => {
      bubble.place(x);
      const { left } = root.style;
      return [left, root.style.getPropertyValue("--tail")];
    };
    expect(at(200)).toEqual(["100px", "100px"]);
    // The tail goes on, but not beyond the round corner.
    expect(at(60)).toEqual(["8px", "52px"]);
    expect(at(10)).toEqual(["8px", "18px"]);
    expect(at(399)).toEqual(["192px", "182px"]);
  });
});

describe("the pad", () => {
  const pad = () => root.querySelector<HTMLElement>(".pad")!;
  const knob = () => root.querySelector<HTMLElement>(".pad i")!;
  const touch = (type: string, x: number, y: number) =>
    pad().dispatchEvent(
      Object.assign(new MouseEvent(type, { clientX: x, clientY: y }), {
        pointerId: 1,
      }),
    );
  beforeEach(() => {
    bubble.render({ is: "tilt" });
    pad().getBoundingClientRect = () => new DOMRect(100, 200, 100, 100);
  });

  it("opens with the knob where the head is", () => {
    expect([knob().style.left, knob().style.top]).toEqual(["69%", "12%"]);
    press("Done");
    expect(asks.ask).toHaveBeenLastCalledWith(null);
  });

  it("follows the finger as far as it goes, and says once that it is over", () => {
    touch("pointermove", 150, 250);
    expect(asks.tilt).not.toHaveBeenCalled();
    touch("pointerdown", 169, 250);
    expect(asks.tilt.mock.lastCall![0].x).toBeCloseTo(0.5, 9);
    touch("pointermove", 150, 900);
    const [{ x, y }] = asks.tilt.mock.lastCall!;
    expect(x).toBeCloseTo(0, 9);
    expect(y).toBeCloseTo(1, 9);
    expect(knob().style.top).toBe("88%");
    // The same words again: the knob stays under the finger.
    const held = pad();
    bubble.render({ is: "tilt" });
    expect(pad()).toBe(held);
    touch("pointerup", 150, 900);
    touch("lostpointercapture", 150, 900);
    expect(asks.tilted).toHaveBeenCalledOnce();
    expect(asks.cancel).not.toHaveBeenCalled();
  });

  it("follows the figure while nobody holds it", () => {
    // Why this test matters: from behind a figure left and right change
    // places. A knob that stays would tilt the head the other way at once.
    const left = () => {
      bubble.place(100);
      return knob().style.left;
    };
    asks.knob.mockReturnValue({ x: -0.5, y: -1 });
    expect(left()).toBe("31%");
    touch("pointerdown", 150, 250);
    expect(left()).toBe("50%");
    touch("pointerup", 150, 250);
    asks.knob.mockReturnValue({ x: 1, y: 0 });
    expect(left()).toBe("88%");
    bubble.render(PIN);
    asks.knob.mockClear();
    bubble.place(100);
    expect(asks.knob).not.toHaveBeenCalled();
  });

  it("changes nothing when the browser takes the finger", () => {
    touch("pointerdown", 169, 250);
    touch("pointercancel", 169, 250);
    expect(asks.cancel).toHaveBeenCalledOnce();
    expect(asks.tilted).not.toHaveBeenCalled();
    expect(knob().style.left).toBe("69%");
  });
});
