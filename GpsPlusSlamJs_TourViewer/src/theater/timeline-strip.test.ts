// @vitest-environment jsdom
/**
 * Why these tests matter: on a phone in one hand a drag starts as a tap. One
 * that is read wrong picks a take the person did not want, or starts the
 * next one at the wrong second.
 */
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type Mock,
} from "vitest";
import type { SeenPlay } from "./speech-editor";
import { lanesOf, type SpeechBlock } from "./speech-lanes";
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
  canEdit: true,
  tidied: null,
};
/** The thin strip shows 20 s on this many px, and the open one 10 s. */
const WIDTH_PX = 400;

let root: HTMLElement;
let strip: Strip;
type Asks = Parameters<typeof createStrip>[1];
const PULLED = { isNatural: false, isStopped: false, stop: null };
type Speech = Asks["speech"];
let on: { [K in keyof Omit<Asks, "speech">]: Mock<Asks[K]> } & {
  speech: { [K in keyof Speech]: Mock<Speech[K]> };
};
/** The takes that were drawn last, and what is said in them. */
let play: SeenPlay;
function plays(
  blocks: StripModel["blocks"],
  said: readonly SpeechBlock[] | null = null,
): void {
  const takes = blocks.map(({ take }) => ({ ...take, shownS: take.lengthS }));
  const each = takes.map((take) => [take.takeId, said] as const);
  play = { takes, lanes: lanesOf(takes, Object.fromEntries(each)) };
}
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
    hold: vi.fn(() => false),
    play: vi.fn(),
    speech: {
      play: vi.fn(() => play),
      grab: vi.fn(() => []),
      pull: vi.fn(() => PULLED),
      drop: vi.fn(),
      letBe: vi.fn(),
      listen: vi.fn(),
      meant: vi.fn(),
    },
  };
  loudnessAt.mockClear();
  strip = createStrip(root, on, () => loudnessAt);
});

function draw(change: Partial<StripModel> = {}): void {
  const model = { ...MODEL, ...change };
  plays(model.blocks);
  strip.render(model);
  strip.frame(0, false);
}
const colours = () =>
  [...root.querySelectorAll<HTMLElement>(".lane")].map((lane) =>
    lane.style.getPropertyValue("--colour"),
  );
const area = () => root.querySelector<HTMLElement>(".lanes")!;
const ruler = () => root.querySelector<HTMLElement>(".ruler")!;
const block = () => root.querySelector<HTMLElement>(".block")!;
const at = (type: string, clientX: number, target = area()): void => {
  target.dispatchEvent(new MouseEvent(type, { clientX, bubbles: true }));
};
const named = (label: string) =>
  root.querySelector<HTMLButtonElement>(`[aria-label^="${label}"]`)!;

describe("a finger on the strip", () => {
  it("picks a take with a tap, also with one that trembles", () => {
    draw();
    at("pointerdown", 250, block());
    at("pointermove", 255, block());
    at("pointerup", 255, block());
    block().click();
    expect(on.select).toHaveBeenCalledExactlyOnceWith("one");
    expect(on.seek).not.toHaveBeenCalled();
  });

  it("moves the play head of a thin strip when it slides, whatever it is over", () => {
    draw({ look: "thin" });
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
      at("pointerdown", 150, ruler());
      at("pointermove", 280);
      draw();
      await Promise.resolve();
      watcher.disconnect();
    };

    it("goes on, and tells where it was lifted", async () => {
      await slide();
      at("pointermove", 300, heldBy());
      at("pointerup", 300, heldBy());
      expect(on.seek.mock.calls).toEqual([[7, true], [7.5, true], [7.5]]);
    });

    it("leaves nothing for the next tap", async () => {
      await slide();
      // Its end was never told, as when the browser takes the finger away.
      at("pointerdown", 250, block());
      at("pointerup", 250, block());
      block().click();
      expect(on.seek.mock.calls).toEqual([[7, true]]);
      expect(on.select).toHaveBeenCalledExactlyOnceWith("one");
    });
  });

  it("stays at the end of a take that it passes closely", () => {
    draw({ look: "thin" });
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
    expect(on.seek).toHaveBeenLastCalledWith(7.5);
    // Where there is nothing to open, a tap does not ask for it.
    draw({ look: "thin", canOpen: false });
    at("click", 300);
    expect(on.toggle).toHaveBeenCalledOnce();
  });

  it("keeps the strip's length while it slides", () => {
    // Why this test matters: a strip that grows under the finger runs away.
    draw({ look: "thin" });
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
    draw({ look: "thin" });
    expect(block().style.left).toBe("25%");
    expect(block().style.width).toBe("30%");
    draw();
    expect(block().style.left).toBe("200px");
    expect(block().style.width).toBe("240px");
    expect(block().getAttribute("aria-label")).toBe("King, 0:05 to 0:11");
    expect(block().textContent).toBe("0:06");
  });

  // Frames of an AR session do not wait for the page: one that shows blocks
  // without a place would let every take jump to the left and back.
  it.each(["open", "thin", "desk"] as const)(
    "has each take and the play head in place before the next frame, drawn anew as %s",
    (look) => {
      draw({ look });
      const { left, width } = block().style;
      const old = block();
      const headNow = () => {
        const head = root.querySelector<HTMLElement>(".head")!;
        const { left: at, translate } = head.style;
        return [at || translate, head.textContent];
      };
      const wasHead = headNow();
      expect(wasHead).not.toContain("");
      strip.render({ ...MODEL, look });
      expect(block()).not.toBe(old);
      expect([left, width]).not.toContain("");
      expect([block().style.left, block().style.width]).toEqual([left, width]);
      expect(headNow()).toEqual(wasHead);
    },
  );

  // Why this test matters: a play that grew needs a longer strip. By the old
  // length its last take would be off the strip for one frame.
  it.each(["open", "thin"] as const)(
    "has all in place at once when a longer play is drawn as thin after %s",
    (look) => {
      draw({ look });
      const longer = {
        ...MODEL.blocks[0]!,
        take: { ...TAKE, startS: 25 },
      };
      plays([longer]);
      strip.render({ ...MODEL, look: "thin", blocks: [longer] });
      const placeNow = () => [block().style.left, block().style.width];
      const atOnce = placeNow();
      strip.frame(0, false);
      expect(atOnce).toEqual(placeNow());
      expect(parseFloat(atOnce[0]!)).toBeLessThan(100);
    },
  );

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

  it("keeps the focus on its own actor when another is called alike", () => {
    // Why this test matters: the button of "the King" and that of somebody
    // named "the King" say the same. The next key would mute the wrong voice.
    const NAMED = { ...KING, actorId: "other", name: "the King", isNow: false };
    const lanes = [KING, NAMED];
    draw({ lanes });
    for (const n of [0, 1]) {
      const inLane = (selector: string) =>
        root
          .querySelectorAll(".lane")
          [n]!.querySelector<HTMLButtonElement>(selector)!;
      inLane(".name").focus();
      draw({ lanes });
      expect(document.activeElement).toBe(inLane(".name"));
      inLane(".mute").focus();
      draw({ lanes: [...lanes] });
      expect(document.activeElement).toBe(inLane(".mute"));
    }
  });

  it("keeps the focus on an actor who is renamed", () => {
    draw();
    named("Play the King").focus();
    draw({ lanes: [{ ...KING, name: "Ada" }] });
    expect(document.activeElement).toBe(named("Play Ada"));
  });
});

describe("the strip under a sheet", () => {
  // Why these tests matter: the person jumps to a word and tries a voice
  // there. A tap that takes another character at hand instead closes the
  // sheet they are working in.
  beforeEach(() => draw({ look: "desk", canOpen: false }));

  it("moves the play head with a tap, also on a take", () => {
    at("click", 280, block());
    at("click", 100);
    expect(on.seek.mock.calls).toEqual([[7], [2.5]]);
    expect(on.select).not.toHaveBeenCalled();
    expect(on.toggle).not.toHaveBeenCalled();
  });

  it("does not go to the end of a take that was tapped", () => {
    // From there on it is silent.
    const short = { ...MODEL.blocks[0]!, take: { ...TAKE, lengthS: 3 } };
    const long = { ...TAKE, takeId: "long", actorId: "jester", lengthS: 30 };
    draw({ look: "desk", blocks: [short, { ...short, take: long }] });
    at("click", 316, block());
    expect(on.seek.mock.lastCall![0]).toBeCloseTo(7.9, 6);
    // The way of a keyboard, which is nowhere.
    block().click();
    expect(on.seek).toHaveBeenLastCalledWith(5);
  });

  it("moves it with a finger that slides on the time marks, as often as wanted", () => {
    for (const x of [280, 40]) {
      at("pointerdown", 150, ruler());
      at("pointermove", x);
      at("pointerup", x);
    }
    expect(on.seek.mock.calls).toEqual([[7, true], [7], [1, true], [1]]);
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
    expect(pin(2).style.left).toBe("320px");
    expect(pin(1).getAttribute("aria-label")).toBe("Pin 1 of the King, 0:07");
    draw({ look: "thin", dots: [first, second] });
    expect(pin(1)).toBeNull();
  });

  it("are gone to with a tap, the nearest one to the finger", () => {
    draw({ dots: [first, second] });
    at("click", 288, pin(2));
    at("click", 316, pin(2));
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
    at("click", 290, pin(1));
    expect(on.select).toHaveBeenCalledExactlyOnceWith("one");
    expect(on.goTo).not.toHaveBeenCalled();
    strip.frame(7.4, false);
    expect(pin(1).className).not.toContain("now");
    at("click", 290, pin(1));
    expect(on.goTo).toHaveBeenCalledOnce();
  });

  it("hold a finger that slides past, at their exact moment", () => {
    draw({ dots: [first] });
    at("pointerdown", 0, ruler());
    at("pointermove", 293);
    expect(on.seek).toHaveBeenLastCalledWith(7.25, true);
  });
});

it("says where its play head is, for what grows out of it", () => {
  // Why this test matters: a bubble beside the play head speaks of another
  // moment than the one that it changes.
  expect(strip.headX()).toBe(0);
  draw();
  strip.frame(5, false);
  expect(strip.headX()).toBe(200);
  draw({ look: "thin" });
  strip.frame(5, false);
  expect(strip.headX()).toBe(100);
});

/** The king says something from 1 to 2 of his take, and from 3 to 5: seconds
 *  6 to 7 and 8 to 10 of the scene, 40 px each. */
const SAID = [
  { fromS: 1, toS: 2 },
  { fromS: 3, toS: 5 },
];
const spot = (index: number, end?: "start" | "end") => ({
  ...{ takeId: "one", index, ...(end && { end }) },
});
describe("the speeches of an open strip", () => {
  // Why these tests matter: one finger looks around, plays, moves and crops
  // on the same few pixels. What it changes without being asked, nobody finds
  // again in the play.
  const finger = (
    type: string,
    clientX: number,
    more: { clientY?: number; pointerId?: number; isPrimary?: boolean } = {},
    target: Element = area(),
  ): void => {
    const { clientY = 0, pointerId = 1, isPrimary = true } = more;
    const event = new MouseEvent(type, { clientX, clientY, bubbles: true });
    target.dispatchEvent(Object.assign(event, { pointerId, isPrimary }));
  };
  const lane = () => root.querySelector<HTMLElement>(".lane")!;
  const run = () => root.querySelector<HTMLElement>(".run")!;
  const speeches = () => [...root.querySelectorAll<HTMLElement>(".speech")];
  const tapLane = (x: number): void => {
    finger("pointerdown", x, {}, lane());
    finger("pointerup", x);
    finger("click", x);
  };
  const drag = (...xs: number[]): void => {
    finger("pointerdown", xs[0]!, {}, lane());
    for (const x of xs.slice(1)) finger("pointermove", x);
  };
  /** From where to how many px a second the lanes show. */
  const shift = () => Number.parseFloat(run().style.translate);
  const perS = () => Number.parseFloat(speeches()[0]!.style.width);
  const frame = () => strip.frame(0, false);

  function drawSaid(change: Partial<StripModel> = {}): void {
    const model = { ...MODEL, ...change };
    plays(model.blocks, SAID);
    strip.render(model);
    frame();
  }
  beforeEach(() => {
    vi.useFakeTimers();
    drawSaid();
  });
  afterEach(() => vi.useRealTimers());

  it("lie in their take, each with its sound", () => {
    expect(speeches().map((one) => one.style.left)).toEqual(["240px", "320px"]);
    expect(root.querySelectorAll(".speech svg")).toHaveLength(2);
    // The take is only their ground.
    expect(sounds()).toHaveLength(0);
    expect(block().className).toContain("spoken");
  });

  describe("a tap", () => {
    it("on one gives it handles and plays from there", () => {
      tapLane(270);
      expect(on.play).toHaveBeenCalledExactlyOnceWith(6.75);
      expect(on.speech.meant).toHaveBeenCalledOnce();
      frame();
      expect(speeches()[0]!.classList).toContain("picked");
      expect(on.select).not.toHaveBeenCalled();
    });

    it("on the same one again means its take", () => {
      tapLane(270);
      tapLane(270);
      expect(on.select).toHaveBeenCalledExactlyOnceWith("one");
      frame();
      expect(speeches()[0]!.classList).not.toContain("picked");
    });

    it("beside them means the take, and behind it the moment", () => {
      tapLane(420);
      expect(on.select).toHaveBeenCalledExactlyOnceWith("one");
      tapLane(100);
      expect(on.seek).toHaveBeenCalledExactlyOnceWith(2.5);
      expect(on.play).not.toHaveBeenCalled();
    });

    it("on the grip plays the gap again", () => {
      tapLane(227);
      expect(on.speech.listen).toHaveBeenCalledExactlyOnceWith(spot(0));
    });

    it("under a sheet never takes a take at hand", () => {
      drawSaid({ look: "desk", canOpen: false });
      tapLane(270);
      tapLane(270);
      expect(on.play.mock.calls).toEqual([[6.75], [6.75]]);
      expect(on.select).not.toHaveBeenCalled();
    });

    it("means the take where nothing may be changed", () => {
      drawSaid({ canEdit: false });
      tapLane(270);
      expect(on.select).toHaveBeenCalledExactlyOnceWith("one");
      expect(on.play).not.toHaveBeenCalled();
    });
  });

  describe("a finger that slides", () => {
    it("on a speech moves it, by seconds of the play", () => {
      drag(260, 263);
      expect(on.speech.grab).not.toHaveBeenCalled();
      finger("pointermove", 265);
      expect(on.speech.grab).toHaveBeenCalledExactlyOnceWith(spot(0), false);
      finger("pointermove", 305);
      expect(on.speech.pull).toHaveBeenLastCalledWith(1, 0.12);
      finger("pointerup", 305);
      expect(on.speech.drop).toHaveBeenCalledOnce();
      finger("click", 305);
      expect(on.play).not.toHaveBeenCalled();
      // A mouse is followed by a click, which would send the play head away
      // from the place that is heard again.
      expect(on.seek).not.toHaveBeenCalled();
    });

    // Why this test matters: a thumb at the overview and a finger in the lanes
    // would move them by turns, and one that is lifted start the play.
    it("is not heard while another one is on the whole play", () => {
      const whole = root.querySelector(".overview")!;
      finger("pointerdown", 200, {}, whole);
      const second = { pointerId: 2, isPrimary: false };
      finger("pointerdown", 260, second, lane());
      finger("pointermove", 300, second);
      finger("pointerup", 300, second);
      expect(on.speech.grab).not.toHaveBeenCalled();
      expect(on.hold).toHaveBeenCalledOnce();
      finger("pointerup", 200, {}, whole);
      drag(260, 300);
      expect(on.speech.grab).toHaveBeenCalledOnce();
    });

    it("goes on pulling when the strip is drawn anew under it", () => {
      drag(260, 270);
      drawSaid();
      finger("pointermove", 310);
      finger("pointerup", 310);
      expect(on.speech.pull).toHaveBeenLastCalledWith(1, 0.12);
      expect(on.speech.drop).toHaveBeenCalledOnce();
    });

    it("on a handle crops that end", () => {
      tapLane(270);
      frame();
      drag(293, 288, 273);
      expect(on.speech.grab).toHaveBeenCalledExactlyOnceWith(
        spot(0, "end"),
        false,
      );
      expect(on.speech.pull.mock.lastCall![0]).toBeCloseTo(-0.375, 9);
    });

    // Why this test matters: whoever forgot that it was on would pull the next
    // voice out of its talk.
    it("takes only its character along where that was asked for", () => {
      const along = () => root.querySelector<HTMLButtonElement>(".along")!;
      const isOn = () => along().getAttribute("aria-checked");
      frame();
      expect(along().hidden).toBe(true);
      expect(root.querySelector<HTMLElement>(".time")!.hidden).toBe(false);
      tapLane(270);
      frame();
      expect(along().hidden).toBe(false);
      expect(along().textContent).toBe("Everyone after it");
      along().click();
      expect(along().textContent).toBe("Only this character");
      expect(isOn()).toBe("true");
      drag(270, 275, 300);
      expect(on.speech.grab).toHaveBeenLastCalledWith(spot(0), true);
      // It would jump away from the finger.
      along().click();
      expect(isOn()).toBe("true");
      finger("pointerup", 300);
      const { takeId, index } = spot(0);
      const at = { spot: { takeId, index }, from: 3, to: 5 };
      strip.showReplay(at);
      frame();
      expect(isOn()).toBe("true");
      // Another one is chosen, and the first one again.
      strip.showReplay({ ...at, spot: spot(1, "end") });
      strip.showReplay({ ...at, spot: spot(0, "end") });
      frame();
      expect(isOn()).toBe("false");
      drawSaid({ canEdit: false });
      frame();
      expect(along().hidden).toBe(true);
    });

    it("changes nothing when the phone takes it away", () => {
      drag(260, 300);
      finger("pointercancel", 300);
      expect(on.speech.letBe).toHaveBeenCalledOnce();
      expect(on.speech.drop).not.toHaveBeenCalled();
    });

    it("beside the speeches moves the lanes, and slides on", () => {
      drag(100, 80, 60);
      expect(on.speech.grab).not.toHaveBeenCalled();
      frame();
      expect(shift()).toBe(-20);
      expect(on.seek).not.toHaveBeenCalled();
    });

    it("only looks around where a second is narrower than 12 px", () => {
      const long = { ...TAKE, takeId: "long", actorId: "jester", lengthS: 60 };
      const [first] = MODEL.blocks;
      drawSaid({ blocks: [first!, { ...first!, take: long }] });
      named("Whole play").click();
      vi.advanceTimersByTime(1000);
      for (let i = 0; i < 9; i++) {
        vi.advanceTimersByTime(100);
        frame();
      }
      expect(perS()).toBeLessThan(12);
      const x = Number.parseFloat(speeches()[1]!.style.left) + 5;
      drag(x, x + 40);
      expect(on.speech.grab).not.toHaveBeenCalled();
      expect(named("Back")).not.toBeNull();
    });

    it("moves the lanes where nothing may be changed", () => {
      on.speech.grab.mockReturnValue(null);
      drag(290, 270, 250);
      frame();
      expect(on.speech.pull).not.toHaveBeenCalled();
      expect(shift()).toBe(-20);
    });
  });

  it("is zoomed by two fingers, and keeps the time between them", () => {
    finger("pointerdown", 220, {}, lane());
    finger("pointerdown", 260, { pointerId: 2, isPrimary: false }, lane());
    finger("pointermove", 200);
    finger("pointermove", 280, { pointerId: 2 });
    frame();
    expect(perS()).toBeCloseTo(80, 6);
    // Second 6 was in the middle, and still is.
    expect(6 * 80 + shift()).toBeCloseTo(240, 6);
    finger("pointerup", 280, { pointerId: 2 });
    finger("pointermove", 210);
    frame();
    expect(6 * 80 + shift()).toBeCloseTo(250, 6);
    finger("pointerup", 210);
    expect(on.speech.grab).not.toHaveBeenCalled();
    expect(on.select).not.toHaveBeenCalled();
  });

  it("goes up and down with a finger, when not all lanes fit", () => {
    const rows = root.querySelector<HTMLElement>(".rows")!;
    vi.spyOn(rows, "scrollHeight", "get").mockReturnValue(300);
    vi.spyOn(rows, "clientHeight", "get").mockReturnValue(100);
    finger("pointerdown", 260, { clientY: 90 }, lane());
    finger("pointermove", 263, { clientY: 60 });
    expect(rows.scrollTop).toBe(30);
    finger("pointermove", 330, { clientY: 50 });
    expect(rows.scrollTop).toBe(40);
    expect(on.speech.grab).not.toHaveBeenCalled();
  });

  describe("while it plays", () => {
    beforeEach(() => void on.hold.mockReturnValue(true));

    it("is silent under a finger, and goes on after one that only looked", () => {
      drag(100);
      expect(on.hold).toHaveBeenCalledOnce();
      finger("pointermove", 60);
      expect(on.play).not.toHaveBeenCalled();
      strip.frame(3, false);
      finger("pointerup", 60);
      expect(on.play).toHaveBeenCalledExactlyOnceWith(3);
    });

    it("goes on from where the play head was put", () => {
      finger("pointerdown", 100, {}, ruler());
      finger("pointermove", 120);
      expect(on.seek).toHaveBeenCalledExactlyOnceWith(3, true);
      finger("pointerup", 120);
      expect(on.play).toHaveBeenCalledExactlyOnceWith(3);
    });

    it("stays silent when the phone takes the finger away", () => {
      drag(100, 60);
      finger("pointercancel", 60);
      expect(on.play).not.toHaveBeenCalled();
    });

    it("goes on after a finger that rested, of which no click comes", () => {
      drag(100);
      finger("pointerup", 100);
      vi.advanceTimersByTime(500);
      expect(on.play).toHaveBeenCalledOnce();
    });

    it("stands at a pin that was tapped", () => {
      const dot = { actorId: "king", takeId: "one", n: 1, sceneS: 5.5 };
      drawSaid({ dots: [{ ...dot, isPicked: false }] });
      finger("pointerdown", 220, {}, named("Pin 1"));
      finger("pointerup", 220);
      finger("click", 220);
      vi.advanceTimersByTime(500);
      expect(on.goTo).toHaveBeenCalledOnce();
      expect(on.play).not.toHaveBeenCalled();
    });

    it("plays on when somebody is muted", () => {
      finger("pointerdown", 20, {}, muteButton());
      finger("pointerup", 20);
      muteButton().click();
      expect(on.mute).toHaveBeenCalledOnce();
      expect(on.hold).not.toHaveBeenCalled();
    });

    // Why this test matters: the lanes would run on under two fingers that
    // zoom, only because the first one happened to be on a button.
    it("is silent under two fingers, the first of them on a button", () => {
      finger("pointerdown", 20, {}, muteButton());
      finger("pointerdown", 260, { pointerId: 2, isPrimary: false }, lane());
      expect(on.hold).toHaveBeenCalledOnce();
      finger("pointerup", 260, { pointerId: 2 });
      expect(on.play).not.toHaveBeenCalled();
      finger("pointerup", 20);
      expect(on.play).toHaveBeenCalledOnce();
    });

    // Why this test matters: a mouse that is let go elsewhere is not told of,
    // and the whole play would hear no finger any more.
    it("forgets a mouse that leaves a button and the strip", () => {
      finger("pointerdown", 20, {}, muteButton());
      finger("pointerleave", 20);
      finger("pointerdown", 200, {}, root.querySelector(".overview")!);
      expect(on.hold).toHaveBeenCalledOnce();
    });
  });

  describe("what a pull looks like", () => {
    const pull = () => root.querySelector<HTMLElement>(".pull")!;
    const band = () => root.querySelector<HTMLElement>(".band")!;

    it("says the seconds above the lanes, and marks who goes along", () => {
      on.speech.grab.mockReturnValue([spot(1)]);
      on.speech.pull.mockReturnValue({ ...PULLED, isNatural: true });
      expect(pull().hidden).toBe(true);
      drag(360, 370);
      frame();
      expect(pull().hidden).toBe(false);
      // From voice to voice: 6.9 to 8.1.
      expect(pull().textContent).toBe("1.2\u00a0s");
      expect(pull().classList).toContain("natural");
      expect(root.classList).toContain("pulls");
      const [first, second] = speeches();
      expect(first!.classList).not.toContain("moves");
      expect(second!.classList).toContain("moves");
      expect(Number.parseFloat(band().style.width)).toBeCloseTo(48, 6);
      finger("pointerup", 370);
      frame();
      expect(pull().hidden).toBe(true);
    });

    it("has red stripes where two talk at once", () => {
      const jester = { ...TAKE, takeId: "two", actorId: "jester", startS: 2.5 };
      const both = [MODEL.blocks[0]!, { ...MODEL.blocks[0]!, take: jester }];
      const lanes = [KING, { ...KING, actorId: "jester", name: "Jester" }];
      drawSaid({ blocks: both, lanes });
      const at = { takeId: "one", index: 0 };
      strip.showReplay({ spot: at, from: 4, to: 6 });
      frame();
      expect(band().classList).toContain("overlaps");
      expect(named("Play this place").textContent).toContain(
        "Jester and King at once",
      );
    });

    it("is called off when the state does not allow it any more", () => {
      on.speech.pull.mockReturnValue(null);
      drag(360, 370);
      frame();
      expect(pull().hidden).toBe(true);
      expect(root.classList).not.toContain("pulls");
    });
  });

  it("plays the last place again, once there is one", () => {
    const says = () => named("Play this place");
    expect(says().disabled).toBe(true);
    expect(says().textContent).toMatch(/^Drag a speech/);
    strip.showReplay({ spot: spot(0, "end"), from: 4, to: 7 });
    frame();
    expect(says().textContent).toMatch(/^1.0\u00a0sKing, all/);
    // After an undo of a crop its handles are there again.
    expect(speeches()[0]!.classList).toContain("picked");
    says().click();
    expect(on.speech.listen).toHaveBeenCalledExactlyOnceWith(spot(0, "end"));
  });

  it("shows pale what was cropped, as long as it is tapped", () => {
    const pauses = [{ fromS: 4, toS: 5.5, lengthS: 1.5 }];
    const [first] = MODEL.blocks;
    drawSaid({ blocks: [{ ...first!, take: { ...TAKE, pauses } }] });
    const ghosts = () => [...root.querySelectorAll<HTMLElement>(".ghost")];
    expect(ghosts().every((one) => one.hidden)).toBe(true);
    tapLane(340);
    frame();
    expect(ghosts()[1]!.hidden).toBe(false);
    expect(speeches()[1]!.style.width).toBe("40px");
    expect(ghosts()[1]!.style.width).toBe("80px");
  });

  it("is moved with a keyboard, too", () => {
    const event = new KeyboardEvent("keydown", { key: "ArrowLeft" });
    speeches()[1]!.dispatchEvent(event);
    expect(on.speech.grab).toHaveBeenCalledExactlyOnceWith(spot(1), false);
    expect(on.speech.pull).toHaveBeenCalledExactlyOnceWith(-0.1, 0);
    expect(on.speech.drop).toHaveBeenCalledOnce();
  });

  it("keeps a pin on its take while that is pulled", () => {
    const dot = { actorId: "king", takeId: "one", n: 1, sceneS: 7.5 };
    drawSaid({ dots: [{ ...dot, isPicked: false }] });
    expect(named("Pin 1").style.left).toBe("300px");
    const [first] = MODEL.blocks;
    plays([{ ...first!, take: { ...TAKE, startS: 6 } }], SAID);
    frame();
    expect(named("Pin 1").style.left).toBe("340px");
  });

  it("forgets its marks when another look comes", () => {
    tapLane(270);
    drawSaid({ look: "thin" });
    expect(root.querySelector<HTMLElement>(".overview")!.hidden).toBe(true);
    drawSaid();
    expect(speeches()[0]!.classList).not.toContain("picked");
    // Its finger is gone, too.
    drag(260, 300);
    on.speech.letBe.mockClear();
    drawSaid({ look: "still" });
    expect(on.speech.letBe).toHaveBeenCalledOnce();
  });

  it("has no speeches, no view and no overview without a take", () => {
    drawSaid({ blocks: [] });
    expect(root.className).toBe("strip open");
    expect(speeches()).toHaveLength(0);
  });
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

// Why this test matters: a person decides by these numbers about the whole
// play. Two that lie over each other say nothing.
it("shows how long a tidied pause was and becomes, the first of two that touch", () => {
  const { blocks } = MODEL;
  plays(blocks, [
    { fromS: 0, toS: 1 },
    { fromS: 1.2, toS: 1.4 },
    { fromS: 1.6, toS: 2 },
  ]);
  const pause = (index: number, fromS: number) => ({
    ...{ speech: { takeId: "one", index }, fromS, toS: 0.4 },
  });
  const tidied = [pause(1, 2.04), pause(2, 3), pause(7, 9)];
  strip.render({ ...MODEL, look: "desk", canEdit: false, tidied });
  strip.frame(0, false);
  const all = (of: string) => [...root.querySelectorAll<HTMLElement>(of)];
  const numbers = all(".short-numbers span");
  expect(numbers[0]!.textContent).toBe("2.0\u00a0s0.4\u00a0s");
  // One of a speech that is not there is not drawn.
  expect(numbers.map((one) => one.hidden)).toEqual([false, true, true]);
  const bands = all(".short-pauses .band").map((one) => one.hidden);
  expect(bands).toEqual([false, false, true]);
  strip.render(MODEL);
  strip.frame(0, false);
  expect(all(".short-numbers span")).toHaveLength(0);
});
