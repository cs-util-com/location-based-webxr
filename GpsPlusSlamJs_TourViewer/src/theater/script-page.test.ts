// @vitest-environment jsdom
/**
 * Why these tests matter: the person sees this page out of the corner of an
 * eye while they walk and speak. A page that jumps, a tap that is lost, or a
 * place that does something else than it says costs them the scene.
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { runOf } from "../test-support/script-walks";
import { createScriptPage, type ScriptPageAsks } from "./script-page";
import { reduce, type ScriptAction, type ScriptRun } from "./script-turns";

const HERE = dirname(fileURLToPath(import.meta.url));
const HTML = readFileSync(resolve(HERE, "../../theater.html"), "utf8");
const [, BODY] = /<body>([\s\S]*)<script type="module">/.exec(HTML)!;
/** Each line is so high, and so much of the page is above the one at hand. */
const LINE_PX = 40;
const ABOVE_PX = 50;

const $ = <T extends HTMLElement = HTMLElement>(selector: string): T =>
  document.querySelector<T>(`.acting ${selector}`)!;
let clockS = 0;
let isCalm = false;
let page: ReturnType<typeof createScriptPage>;
let run: ScriptRun;
const tap = vi.fn<ScriptPageAsks["tap"]>();
const stop = vi.fn();

const script = () => $(".play-text");
const lines = () => [...script().children] as HTMLElement[];
const nowAt = () => lines().findIndex((node) => node.classList.contains("now"));
function draw(now: number, isRunning = true): void {
  clockS = now;
  page.render({ run, now, isRunning, hears: false, time: "0:01" });
}
/** One picture after the other, as in AR. */
function drawUntil(untilS: number): void {
  while (clockS < untilS) draw(clockS + 1 / 30);
}
const did = (action: ScriptAction): void => {
  run = reduce(run, action);
};

beforeEach(() => {
  document.body.innerHTML = BODY!;
  vi.clearAllMocks();
  clockS = 0;
  isCalm = false;
  // jsdom lays nothing out.
  let scrolledPx = 0;
  script().style.scrollPaddingTop = `${ABOVE_PX}px`;
  Object.defineProperties(script(), {
    clientHeight: { value: 200 },
    scrollHeight: { get: () => lines().length * LINE_PX + 200 },
    scrollTop: {
      get: () => scrolledPx,
      set: (px: number) => (scrolledPx = px),
    },
  });
  page = createScriptPage(document.querySelector<HTMLElement>(".acting")!, {
    nameOf: (actorId) => ({ o: "Ada", v: "King" })[actorId] ?? "",
    colourOf: () => "red",
    ...{ tap, stop },
    clockS: () => clockS,
    isCalm: () => isCalm,
  });
});

/** Puts each line where it would be. */
function layOut(heightPx = LINE_PX): void {
  lines().forEach((node, i) => {
    Object.defineProperty(node, "offsetTop", {
      value: i * LINE_PX,
      configurable: true,
    });
    Object.defineProperty(node, "offsetHeight", {
      value: heightPx,
      configurable: true,
    });
  });
}

describe("the page of the script", () => {
  // Why this test matters: a name that is missing must not leave a full stop.
  it("prints names, notes and words, and marks the own lines", () => {
    const [first, second, third] = runOf("ovs").lines;
    const parts = [
      {
        lines: [
          { ...first!, text: "(bows) Good day." },
          { ...second!, note: "angry" },
          third!,
        ],
      },
    ];
    run = { ...runOf("ovs"), lines: parts[0]!.lines };
    draw(0);
    expect(lines().map((node) => node.textContent.trim())).toEqual([
      "Ada. (bows) Good day.",
      "King. (angry) Hm.",
      "Hm.",
    ]);
    expect(lines()[0]!.querySelector(".words .note")?.textContent).toBe(
      "(bows)",
    );
    expect(lines().map((node) => node.classList.contains("mine"))).toEqual([
      ...[true, false, false],
    ]);
    expect(nowAt()).toBe(0);
  });

  // Why this test matters: it is gone with the take, and the next play does
  // not begin with the lines of this one.
  it("is there only while it is shown", () => {
    run = runOf("ov");
    draw(0);
    page.render(null);
    expect(document.querySelector<HTMLElement>(".acting")!.hidden).toBe(true);
    expect(lines()).toHaveLength(0);
  });

  // Why this test matters: words that go on beside a voice show where it is.
  it("lights the words of others only", () => {
    run = runOf("ov");
    draw(1);
    expect(script().querySelectorAll(".lit")).toHaveLength(0);
    did({ type: "said", now: 1 });
    draw(run.beganS! + 0.1);
    expect(lines()[1]!.querySelectorAll(".lit")).toHaveLength(1);
  });

  // Why this test matters: a page that jumps is lost to somebody who walks.
  it("glides to the next line, and stands at once where that is asked", () => {
    for (isCalm of [false, true]) {
      run = runOf("vsvsvo");
      draw(0);
      layOut();
      const at: number[] = [];
      while (run.phase === "line" && run.at < 4) {
        did({ type: "tick", now: clockS + 1 / 30 });
        draw(clockS + 1 / 30);
        at.push(script().scrollTop);
      }
      drawUntil(clockS + 1);
      expect(script().scrollTop).toBe(4 * LINE_PX - ABOVE_PX);
      const steps = at.slice(1).map((px, i) => px - at[i]!);
      expect(Math.min(...steps)).toBeGreaterThanOrEqual(0);
      const mostPx = isCalm ? 2 * LINE_PX : LINE_PX / 4;
      expect(Math.max(...steps)).toBeLessThan(mostPx);
      page.render(null);
      script().scrollTop = 0;
      clockS = 0;
    }
  });
});

describe("a finger on the page", () => {
  const scrollTo = (px: number) => {
    script().scrollTop = px;
    script().dispatchEvent(new Event("scroll"));
  };

  // Why this test matters: who looks ahead must be able to read there, and
  // must not have to find the way back while the own turn has come.
  it("moves it for a while, and the own turn takes it back", () => {
    run = runOf("sso");
    draw(0);
    layOut();
    script().dispatchEvent(new Event("touchstart"));
    scrollTo(150);
    draw(0.5);
    expect(script().scrollTop).toBe(150);
    did({ type: "tick", now: 9 });
    expect(run.at).toBe(2);
    draw(9);
    expect(script().style.overflow).toBe("hidden");
    drawUntil(10);
    expect(script().style.overflow).toBe("");
    expect(script().scrollTop).toBe(2 * LINE_PX - ABOVE_PX);
  });

  // Why this test matters: a line longer than the page is read by scrolling in
  // it. It would jump back to its first word in the middle of a sentence.
  it("stays where it is within a long own line", () => {
    for (const [heightPx, stays] of [
      [600, true],
      [LINE_PX, false],
    ] as const) {
      run = runOf("vvo");
      draw(0);
      layOut(heightPx);
      did({ type: "tick", now: 9 });
      drawUntil(10);
      const placePx = script().scrollTop;
      scrollTo(120);
      drawUntil(15);
      expect(script().scrollTop).toBe(stays ? 120 : placePx);
      page.render(null);
      script().scrollTop = 0;
      clockS = 0;
    }
  });

  // Why this test matters: a tap on the wrong line would throw away what was
  // said since. Only those that were said can be said again.
  it("goes back to an own line that was said, and to no other", () => {
    run = runOf("ovo");
    draw(0.5);
    lines()[0]!.click();
    did({ type: "said", now: 1 });
    draw(1.5);
    lines()[1]!.click();
    lines()[2]!.click();
    expect(tap).not.toHaveBeenCalled();
    expect(lines()[0]!.getAttribute("aria-label")).toBe(
      "Say it again from here: Hm.",
    );
    lines()[0]!.querySelector("i")!.click();
    expect(tap.mock.calls).toEqual([[{ backTo: 0 }]]);
    lines()[0]!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    expect(tap).toHaveBeenCalledTimes(2);
  });
});

describe("the place for the thumb", () => {
  const down = () => $(".thumb").dispatchEvent(new Event("pointerdown"));

  // Why this test matters: the line is over when the thumb comes down, not
  // when it is lifted, and one touch is one tap.
  it("counts from the touch on, once, and also with a keyboard", () => {
    run = runOf("ovo");
    draw(1);
    down();
    $(".thumb").dispatchEvent(new MouseEvent("click", { detail: 1 }));
    expect(tap.mock.calls).toEqual([["said"]]);
    $(".thumb").click();
    expect(tap).toHaveBeenCalledTimes(2);
  });

  // Why this test matters: while somebody else speaks a tap may cut in, or do
  // nothing. It must never end a line that nobody has said.
  it("does what it says", () => {
    run = runOf("ovo");
    did({ type: "said", now: 1 });
    draw(1.5);
    expect($(".thumb b").textContent).toBe("Cut in");
    down();
    run = runOf("so");
    draw(1.6);
    expect($(".thumb").getAttribute("aria-disabled")).toBe("true");
    down();
    expect(tap.mock.calls).toEqual([["cut"]]);
  });

  // Why this test matters: both are taps of their own beside it.
  it("has the last try and the end beside it", () => {
    run = runOf("vo");
    draw(0.5);
    expect($<HTMLButtonElement>(".say-again").disabled).toBe(true);
    run = runOf("ov");
    draw(0.5);
    $(".say-again").click();
    $(".stop").click();
    expect(tap.mock.calls).toEqual([["again"]]);
    expect(stop).toHaveBeenCalledTimes(1);
    expect($(".taping span").textContent).toBe("0:01");
  });
});
