// @vitest-environment jsdom
/**
 * Why these tests matter: the page wires the finger, the phone and the play to
 * one figure. Each works alone; only here does it show that the right one
 * moves it, and that it comes to rest when let go. The stage and the browser's
 * sensor are replaced: neither exists here.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Performer } from "../../theater/library-sheet";
import type { ActedSheet } from "./acted-figure";
import { phoneRotation } from "./head-angles";
import { PLAY_S } from "./small-play";
import type { TryOutDevice } from "./try-out-device";
import { startTryOut } from "./try-out-page";
import type { Shown, TryOutStage } from "./try-out-stage";

const RAD = Math.PI / 180;
const html = readFileSync(
  resolve(import.meta.dirname, "../../../character-try-out.html"),
  "utf8",
);
const $ = (selector: string) => document.querySelector<HTMLElement>(selector)!;

let frames: FrameRequestCallback[] = [];
let ms = 0;
/** What was drawn last. */
let last: readonly Shown[] = [];
let alpha = 0;
const run = (seconds: number): void => {
  for (let t = 0; t < seconds; t += 0.05) {
    ms += 50;
    for (const frame of frames.splice(0)) frame(ms);
  }
};
const settle = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};
const finger = (type: string, x: number, y: number, on = $("#stage")) =>
  on.dispatchEvent(
    Object.assign(
      new MouseEvent(type, {
        ...{ bubbles: true, button: 0, clientX: x, clientY: y },
      }),
      {
        ...{ pointerId: 1, isPrimary: true },
      },
    ),
  );

function fakeDevice(over: Partial<TryOutDevice> = {}): TryOutDevice {
  const made = new Set<string>();
  const stage: TryOutStage = {
    add: (id) => void made.add(id),
    has: (id) => made.has(id),
    showOne: (one) => void (last = [one]),
    showPlay: (all) => void (last = all),
    act: () => undefined,
    work: () => true,
    jump: () => undefined,
    partAt: (y) => (y < 200 ? "head" : "body"),
    spanPx: () => 400,
  };
  return {
    saved: () => Promise.resolve([{ id: "mine", name: "Mine" }]),
    performer: () => Promise.resolve({ sure: "neck" } as Performer),
    paintFace: () => Promise.resolve(),
    acted: (id) =>
      Promise.resolve({ key: id, sure: "neck", kept: null } as ActedSheet),
    stage: () => stage,
    sensor: (_page, onState) => ({
      start: () => onState("works"),
      stop: () => onState("off"),
      rotation: () => phoneRotation({ alpha, beta: 60, gamma: 0 }, 0),
    }),
    ...over,
  };
}
it("is busy until somebody is on the stage", async () => {
  startTryOut(document, fakeDevice());
  expect($("#stage").getAttribute("aria-busy")).toBe("true");
  await settle();
  expect($("#stage").getAttribute("aria-busy")).toBe("false");
});

async function start(search: string, over?: Partial<TryOutDevice>) {
  history.replaceState(null, "", `/${search}`);
  startTryOut(document, fakeDevice(over));
  await settle();
  run(0.1);
}
const yaw = () => last[0]!.role.offset.yaw / RAD;

beforeEach(() => {
  document.body.innerHTML = /<body>([\s\S]*)<script type="module">/.exec(
    html,
  )![1]!;
  [frames, ms, last, alpha] = [[], 0, [], 0];
  HTMLElement.prototype.setPointerCapture = () => undefined;
  vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) =>
    frames.push(frame),
  );
});
afterEach(() => vi.unstubAllGlobals());

it("shows the newest saved character at once, and keeps it in the address", async () => {
  await start("");
  expect(last[0]!.id).toBe("mine");
  expect(location.search).toBe("?v=a&character=mine");
  expect($("#none").hidden).toBe(true);
});

it("shows the King and the way to the maker when none is saved", async () => {
  await start("", { saved: () => Promise.resolve([]) });
  expect(last[0]!.id).toBe("builtin:king");
  expect($("#none").hidden).toBe(false);
  expect($("#none a").getAttribute("href")).toBe(
    "./theater-skeleton.html?start=new",
  );
});

it("says why when the browser keeps no characters, and shows the King", async () => {
  await start("", { saved: () => Promise.reject(new Error("No room here.")) });
  expect($("#note").textContent).toBe("No room here.");
  expect(last[0]!.id).toBe("builtin:king");
});

// Why: the first frame puts a figure where it stands. Drawn from where the play
// was while the skeletons were made, it turned round at the start.
it("begins the play anew with the skeletons, from its first moment", async () => {
  let isMade = false;
  const device = fakeDevice();
  await start("?play=skeleton", {
    stage: (...given) => ({ ...device.stage(...given), work: () => isMade }),
  });
  expect(yaw()).toBeCloseTo(0, 3);
  run(3);
  expect(yaw()).toBeCloseTo(-60, 3);
  isMade = true;
  run(0.05);
  expect(yaw()).toBeCloseTo(0, 3);
});

it("turns the head with a finger, and lets it go back to rest", async () => {
  await start("?v=a");
  expect($("#hint").hidden).toBe(false);
  finger("pointerdown", 100, 100);
  finger("pointermove", 180, 100, document.body);
  run(1);
  expect(yaw()).toBeCloseTo(60, 0);
  expect($("#hint").hidden).toBe(true);
  finger("pointerup", 180, 100, document.body);
  run(4);
  expect(yaw()).toBeCloseTo(0, 1);
});

it("turns the head as far as the phone while the place is held", async () => {
  alpha = 300;
  await start("?v=b");
  alpha = 310;
  run(0.5);
  expect(yaw()).toBe(0);
  finger("pointerdown", 100, 600, $("#hold"));
  run(0.1);
  alpha = 350;
  run(1);
  expect(yaw()).toBeCloseTo(40, 0);
  finger("pointerup", 100, 600, $("#hold"));
  run(4);
  expect(yaw()).toBeCloseTo(0, 1);
});

// Why this test matters: a finger that lifts after another way was chosen would
// stay down for the first one, and every later drag would count as two fingers.
it("forgets a finger that is down while another way is chosen", async () => {
  await start("?v=a");
  finger("pointerdown", 100, 100);
  finger("pointermove", 180, 100, document.body);
  run(1);
  $('[data-variant="c"]').click();
  finger("pointerup", 180, 100, document.body);
  $('[data-variant="a"]').click();
  run(4);
  expect(yaw()).toBeCloseTo(0, 1);
});

// Why this test matters: how the phone is turned is read only while it moves
// the figure, not all the time the page is open.
it("no longer reads the phone once another way is chosen", async () => {
  const stop = vi.fn();
  await start("?v=b", {
    sensor: () => ({ start: () => undefined, stop, rotation: () => null }),
  });
  expect(stop).not.toHaveBeenCalled();
  $('[data-variant="a"]').click();
  expect(stop).toHaveBeenCalledOnce();
});

it("lets the finger do it, and says so, without a sensor", async () => {
  await start("?v=b", {
    sensor: (_page, onState) => ({
      start: () => onState("missing"),
      stop: () => undefined,
      rotation: () => null,
    }),
  });
  expect($("#hold").hidden).toBe(true);
  expect($("#hint").textContent).toContain("finger");
  finger("pointerdown", 100, 100);
  finger("pointermove", 180, 100, document.body);
  run(1);
  expect(yaw()).toBeGreaterThan(50);
});

it("plays the small play with the King beside it", async () => {
  await start("?v=c");
  await settle();
  run(PLAY_S / 2);
  expect(last.map(({ id }) => id)).toEqual(["mine", "builtin:king"]);
});

it("talks while it is told to", async () => {
  await start("?v=a");
  expect(last[0]!.role.isSpeaking).toBe(false);
  $("#talk").click();
  run(0.1);
  expect(last[0]!.role.isSpeaking).toBe(true);
  expect($("#talk").getAttribute("aria-pressed")).toBe("true");
});
