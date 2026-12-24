// @vitest-environment jsdom
/**
 * Why these tests matter: on a phone in one hand a drag starts as a tap. One
 * that is read wrong picks a take the person did not want, or starts the
 * next one at the wrong second.
 */
import { beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { createStrip, type Strip, type StripModel } from "./timeline-strip";

const KING = {
  actorId: "king",
  name: "King",
  colour: "#c8374a",
  isUsed: true,
  isNow: true,
};
const TAKE = { takeId: "one", actorId: "king", startS: 5, lengthS: 6 };
const MODEL: StripModel = {
  look: "open",
  lanes: [KING],
  blocks: [{ take: TAKE, look: "", isMissing: false }],
  live: null,
  canOpen: true,
};
/** The strip shows 20 s on this many px. */
const WIDTH_PX = 400;

let root: HTMLElement;
let strip: Strip;
type Asks = Parameters<typeof createStrip>[1];
let on: { [K in keyof Asks]: Mock<Asks[K]> };

beforeEach(() => {
  document.body.innerHTML = "<section></section>";
  root = document.querySelector("section")!;
  HTMLElement.prototype.setPointerCapture = vi.fn();
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
    left: 0,
    width: WIDTH_PX,
  } as DOMRect);
  on = {
    seek: vi.fn(),
    select: vi.fn(),
    pick: vi.fn(),
    toggle: vi.fn(),
    playPause: vi.fn(),
  };
  strip = createStrip(root, on);
});

function draw(change: Partial<StripModel> = {}): void {
  strip.render({ ...MODEL, ...change });
  strip.frame(0, false);
}
const area = () => root.querySelector<HTMLElement>(".lanes")!;
const block = () => root.querySelector<HTMLElement>(".block")!;
const at = (type: string, clientX: number, target = area()): void => {
  target.dispatchEvent(new MouseEvent(type, { clientX, bubbles: true }));
};
const named = (label: string) =>
  root.querySelector<HTMLButtonElement>(`[aria-label^="${label}"]`)!;

describe("a finger on the strip", () => {
  it("picks a take with a tap, also with one that trembles", () => {
    draw();
    at("pointerdown", 150, block());
    at("pointermove", 155, block());
    at("pointerup", 155, block());
    block().click();
    expect(on.select).toHaveBeenCalledExactlyOnceWith("one");
    expect(on.seek).not.toHaveBeenCalled();
  });

  it("moves the play head when it slides, whatever it is over", () => {
    draw();
    at("pointerdown", 150, block());
    at("pointermove", 280, block());
    at("pointerup", 280);
    at("click", 280);
    expect(on.seek.mock.calls).toEqual([[14]]);
    expect(on.select).not.toHaveBeenCalled();
  });

  it("stays at the end of a take that it passes closely", () => {
    draw();
    at("pointerdown", 0);
    at("pointermove", 224);
    expect(on.seek).toHaveBeenLastCalledWith(11);
  });

  it("opens the thin strip, and moves the head on the open one", () => {
    draw({ look: "thin" });
    at("click", 300);
    expect(on.toggle).toHaveBeenCalledOnce();
    draw();
    at("click", 300);
    expect(on.seek).toHaveBeenLastCalledWith(15);
    // Where there is nothing to open, a tap does not ask for it.
    draw({ look: "thin", canOpen: false });
    at("click", 300);
    expect(on.toggle).toHaveBeenCalledOnce();
  });

  it("keeps the strip's length while it slides", () => {
    // Why this test matters: a strip that grows under the finger runs away.
    draw();
    const left = () => block().style.left;
    const before = left();
    at("pointerdown", 0);
    at("pointermove", 300);
    strip.frame(60, false);
    expect(left()).toBe(before);
    at("pointerup", 300);
    strip.frame(60, false);
    expect(left()).not.toBe(before);
  });
});

describe("the strip", () => {
  it("draws each take where it is in the scene", () => {
    draw();
    expect(block().style.left).toBe("25%");
    expect(block().style.width).toBe("30%");
    expect(block().getAttribute("aria-label")).toBe("King, 0:05 to 0:11");
    expect(block().textContent).toBe("0:06");
  });

  it("lets the take that is recorded grow", () => {
    draw({
      look: "line",
      blocks: [],
      live: { actorId: "king", startS: 2 },
    });
    strip.frame(8, false);
    expect(block().style.left).toBe("10%");
    expect(block().style.width).toBe("30%");
  });

  it("says that a take cannot be played", () => {
    draw({ blocks: [{ take: TAKE, look: "picked", isMissing: true }] });
    expect(block().className).toBe("block picked missing");
    expect(block().getAttribute("aria-label")).toContain("cannot be played");
  });

  it("offers who can be played, and names who is new", () => {
    draw({ lanes: [{ ...KING, isUsed: false }] });
    named("Add the King").click();
    expect(on.pick).toHaveBeenCalledExactlyOnceWith("king");
  });

  it("plays and pauses with one button that says which", () => {
    draw();
    named("Play the scene").click();
    expect(on.playPause).toHaveBeenCalledOnce();
    strip.frame(1, true);
    expect(named("Pause")).not.toBeNull();
    draw({ look: "still" });
    expect(named("Play the scene").disabled).toBe(true);
    // A scene without a take has nothing to play.
    draw({ blocks: [] });
    expect(named("Play the scene").style.visibility).toBe("hidden");
  });
});
