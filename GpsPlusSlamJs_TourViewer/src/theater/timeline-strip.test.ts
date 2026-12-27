// @vitest-environment jsdom
/**
 * Why these tests matter: on a phone in one hand a drag starts as a tap. One
 * that is read wrong picks a take the person did not want, or starts the
 * next one at the wrong second.
 */
import { beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import {
  createStrip,
  LANE_COLOURS,
  type Strip,
  type StripModel,
} from "./timeline-strip";

const KING: StripModel["lanes"][number] = {
  actorId: "king",
  name: "King",
  n: 0,
  isUsed: true,
  isNow: true,
  tap: "play",
  isMuted: false,
};
const TAKE = { takeId: "one", actorId: "king", startS: 5, lengthS: 6 };
const MODEL: StripModel = {
  look: "open",
  lanes: [KING],
  blocks: [{ take: TAKE, look: "", isMissing: false, hasSound: true }],
  dots: [],
  live: null,
  canOpen: true,
};
/** The strip shows 20 s on this many px. */
const WIDTH_PX = 400;

let root: HTMLElement;
let strip: Strip;
type Asks = Parameters<typeof createStrip>[1];
let on: { [K in keyof Asks]: Mock<Asks[K]> };
/** The king says something in the first second of his take. */
const loudnessAt = vi.fn((t: number) => (t < 1 ? 1 : 0));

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
    goTo: vi.fn(),
    mute: vi.fn(),
  };
  loudnessAt.mockClear();
  strip = createStrip(root, on, () => loudnessAt);
});

function draw(change: Partial<StripModel> = {}): void {
  strip.render({ ...MODEL, ...change });
  strip.frame(0, false);
}
const colours = () =>
  [...root.querySelectorAll<HTMLElement>(".lane")].map((lane) =>
    lane.style.getPropertyValue("--colour"),
  );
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
    expect(on.seek.mock.calls).toEqual([[14, true], [14]]);
    expect(on.select).not.toHaveBeenCalled();
  });

  // Why these tests matter: a take is read while a finger is on its way, and
  // the strip is drawn anew for its sound. The play head has to stay with the
  // finger then, and where that is lifted, also beside the strip.
  describe("while the strip is drawn anew under it", () => {
    /** What the browser sends the finger's events to: the one that holds it,
     *  as long as that is on the page all the time. */
    const heldBy = (): HTMLElement => {
      const holds = vi.mocked(HTMLElement.prototype.setPointerCapture).mock
        .contexts[0] as HTMLElement;
      const wasTaken = isTaken.has(holds);
      return holds.isConnected && !wasTaken ? holds : document.body;
    };
    let isTaken: Set<Node>;
    const silent = { ...MODEL.blocks[0]!, hasSound: false };
    const slide = async (): Promise<void> => {
      draw({ blocks: [silent] });
      isTaken = new Set();
      const watcher = new MutationObserver((changes) => {
        for (const { removedNodes } of changes)
          for (const node of removedNodes) isTaken.add(node);
      });
      watcher.observe(document.body, { childList: true, subtree: true });
      at("pointerdown", 150);
      at("pointermove", 280);
      draw();
      await Promise.resolve();
      watcher.disconnect();
    };

    it("goes on, and tells where it was lifted", async () => {
      await slide();
      at("pointermove", 300, heldBy());
      at("pointerup", 300, heldBy());
      expect(on.seek.mock.calls).toEqual([[14, true], [15, true], [15]]);
    });

    it("leaves nothing for the next tap", async () => {
      await slide();
      // Its end was never told, as when the browser takes the finger away.
      at("pointerdown", 150, block());
      at("pointerup", 150, block());
      block().click();
      expect(on.seek.mock.calls).toEqual([[14, true]]);
      expect(on.select).toHaveBeenCalledExactlyOnceWith("one");
    });
  });

  it("stays at the end of a take that it passes closely", () => {
    draw();
    at("pointerdown", 0);
    at("pointermove", 224);
    expect(on.seek).toHaveBeenLastCalledWith(11, true);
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
    draw({
      blocks: [
        { take: TAKE, look: "picked", isMissing: true, hasSound: false },
      ],
    });
    expect(block().className).toBe("block picked missing");
    expect(block().getAttribute("aria-label")).toContain("cannot be played");
  });

  it.each([
    ["add", "Add the King"],
    ["play", "Play the King"],
    ["select", "Select the King"],
  ] as const)("says that a tap on a name means: %s", (tap, label) => {
    draw({ lanes: [{ ...KING, tap }] });
    named(label).click();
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

const muteButton = (name = "King") => named(`Mute ${name}`);
const sounds = () => root.querySelectorAll(".block svg");

describe("the sound of a take", () => {
  // Why these tests matter: who speaks when is seen here and nowhere else,
  // also of somebody who is muted. And it is worked out from thousands of
  // values, which no frame has the time for.
  it.each(["open", "desk"] as const)("is drawn in its block: %s", (look) => {
    draw({ look, lanes: [{ ...KING, isMuted: true }] });
    expect(sounds()).toHaveLength(1);
    expect(root.querySelector(".lane")!.className).toContain("muted");
  });

  it("is not drawn in a thin strip, nor before it is known", () => {
    draw({ look: "thin" });
    expect(sounds()).toHaveLength(0);
    const [block] = MODEL.blocks;
    draw({ blocks: [{ ...block!, hasSound: false }] });
    expect(sounds()).toHaveLength(0);
  });

  it("is worked out once, and again only when the take has another length", () => {
    draw();
    const { length } = loudnessAt.mock.calls;
    expect(length).toBeGreaterThan(0);
    draw({ look: "desk" });
    for (let i = 0; i < 100; i++) strip.frame(i / 10, true);
    expect(loudnessAt).toHaveBeenCalledTimes(length);
    const [block] = MODEL.blocks;
    draw({ blocks: [{ ...block!, take: { ...TAKE, lengthS: 3 } }] });
    expect(loudnessAt.mock.calls.length).toBeGreaterThan(length);
  });

  // Why this test matters: whoever cropped a word away sees it still there,
  // and believes that it is heard.
  it("is flat where a word was cropped", () => {
    const [block] = MODEL.blocks;
    draw();
    const spoken = sounds()[0]!.innerHTML;
    const flatStrip = createStrip(root, on, () => () => 0);
    flatStrip.render(MODEL);
    const flat = sounds()[0]!.innerHTML;
    expect(flat).not.toBe(spoken);
    const pauses = [{ fromS: 0, toS: 1.5, lengthS: 1.5 }];
    draw({ blocks: [{ ...block!, take: { ...TAKE, pauses } }] });
    expect(sounds()[0]!.innerHTML).toBe(flat);
  });
});

describe("the mute button of a lane", () => {
  it("asks for its character, and says whether it is silent", () => {
    draw();
    expect(muteButton().getAttribute("aria-pressed")).toBe("false");
    muteButton().click();
    expect(on.mute).toHaveBeenCalledExactlyOnceWith("king");
    expect(on.pick).not.toHaveBeenCalled();
    expect(on.seek).not.toHaveBeenCalled();
    draw({ lanes: [{ ...KING, isMuted: true }] });
    expect(muteButton().getAttribute("aria-pressed")).toBe("true");
  });

  it("is there only for who has a voice, where the lanes are open", () => {
    draw({ lanes: [{ ...KING, isUsed: false }] });
    expect(muteButton()).toBeNull();
    draw({ look: "thin" });
    expect(muteButton()).toBeNull();
  });

  it("keeps the focus when it is tapped", () => {
    // Why: every tap draws the strip anew. Whoever uses a keyboard would
    // begin at the top of the page after each.
    draw();
    muteButton().focus();
    draw({ lanes: [{ ...KING, isMuted: true }] });
    expect(document.activeElement).toBe(muteButton());
  });
});

describe("the strip under a sheet", () => {
  // Why these tests matter: the person jumps to a word and tries a voice
  // there. A tap that takes another character at hand instead closes the
  // sheet they are working in.
  beforeEach(() => draw({ look: "desk", canOpen: false }));

  it("moves the play head with a tap, also on a take", () => {
    at("click", 200, block());
    at("click", 300);
    expect(on.seek.mock.calls).toEqual([[10], [15]]);
    expect(on.select).not.toHaveBeenCalled();
    expect(on.toggle).not.toHaveBeenCalled();
  });

  it("does not go to the end of a take that was tapped", () => {
    // From there on it is silent.
    at("click", 217, block());
    expect(on.seek.mock.lastCall![0]).toBeCloseTo(10.85, 6);
    // The way of a keyboard, which is nowhere.
    block().click();
    expect(on.seek).toHaveBeenLastCalledWith(5);
  });

  it("moves it with a finger that slides, as often as wanted", () => {
    for (const x of [280, 40]) {
      at("pointerdown", 150, block());
      at("pointermove", x, block());
      at("pointerup", x);
    }
    expect(on.seek.mock.calls).toEqual([[14, true], [14], [2, true], [2]]);
  });

  it("does nothing for a tap on a name", () => {
    const name = root.querySelector<HTMLElement>(".name")!;
    expect(name.textContent).toBe("King");
    at("click", 20, name);
    expect(on.pick).not.toHaveBeenCalled();
    expect(on.seek).not.toHaveBeenCalled();
  });

  it("stays where it was scrolled to when it is drawn anew", () => {
    const rows = () => root.querySelector<HTMLElement>(".rows")!;
    rows().scrollTop = 30;
    draw({ look: "desk", lanes: [{ ...KING, isMuted: true }] });
    expect(rows().scrollTop).toBe(30);
  });
});

describe("the pins on the strip", () => {
  // Why these tests matter: a pin is as small as a finger is wide, and two of
  // them may stand next to each other. The one that opens is the one that the
  // next touch changes.
  const dot = (n: number, sceneS: number, isPicked = false) => ({
    ...{ actorId: "king", takeId: "one", n, sceneS, isPicked },
  });
  const [first, second] = [dot(1, 7.25), dot(2, 8)];
  const pin = (n: number) => named(`Pin ${n} of the King`);

  it("stand on their take with their number, once it is open", () => {
    draw({ dots: [first, second] });
    expect(pin(2).textContent).toBe("2");
    expect(pin(2).style.left).toBe("40%");
    expect(pin(1).getAttribute("aria-label")).toBe("Pin 1 of the King, 0:07");
    draw({ look: "thin", dots: [first, second] });
    expect(pin(1)).toBeNull();
  });

  it("are gone to with a tap, the nearest one to the finger", () => {
    draw({ dots: [first, second] });
    at("click", 144, pin(2));
    at("click", 153, pin(2));
    // The way of a keyboard, which is nowhere.
    pin(1).click();
    expect(on.goTo.mock.calls).toEqual([[first], [second], [first]]);
    expect(on.seek).not.toHaveBeenCalled();
    expect(on.select).not.toHaveBeenCalled();
  });

  it("give way to their take when one is there already", () => {
    // Why this test matters: a pin may cover all of a short take, which could
    // not be picked any more.
    draw({ dots: [{ ...first, isPicked: true }] });
    strip.frame(7.25, false);
    expect(pin(1).className).toContain("now");
    at("click", 145, pin(1));
    expect(on.select).toHaveBeenCalledExactlyOnceWith("one");
    expect(on.goTo).not.toHaveBeenCalled();
    strip.frame(7.4, false);
    expect(pin(1).className).not.toContain("now");
    at("click", 145, pin(1));
    expect(on.goTo).toHaveBeenCalledOnce();
  });

  it("hold a finger that slides past, at their exact moment", () => {
    draw({ dots: [first] });
    at("pointerdown", 0);
    at("pointermove", 150);
    expect(on.seek).toHaveBeenLastCalledWith(7.25, true);
  });
});

it("says where its play head is, for what grows out of it", () => {
  // Why this test matters: a bubble beside the play head speaks of another
  // moment than the one that it changes.
  expect(strip.headX()).toBe(0);
  draw();
  strip.frame(5, false);
  expect(strip.headX()).toBe(100);
});

describe("the colour of a lane", () => {
  // Why: a host may bring more characters than there are colours. A lane
  // without one has blocks that nobody sees.
  it("is that of its number, and begins again behind the last", () => {
    const lanes = [0, 1, LANE_COLOURS].map((n) => ({
      ...KING,
      actorId: `actor ${n}`,
      n,
    }));
    draw({ lanes });
    expect(colours()).toEqual([
      "var(--theater-lane-1)",
      "var(--theater-lane-2)",
      "var(--theater-lane-1)",
    ]);
  });
});
