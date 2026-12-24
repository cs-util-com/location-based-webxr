/**
 * Why these tests matter: between the tap and the last word of a take there
 * are a question for the microphone, a count, a thumb and a phone that may
 * ring at any moment. Whatever happens, a take that has begun must end up as
 * one that can be decided about, and the microphone must close.
 */
import { configureStore } from "@reduxjs/toolkit";
import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  logged,
  openLast,
  theaterBed,
  type TheaterPage,
} from "../test-support/theater-bed";
import { FakeAudioContext } from "../test-support/theater-audio";
import { FakeRecorder, fakeMicStream } from "../test-support/theater-recorder";
import type { HeldScene } from "./scene-store";
import { createTakeMaker, type TakeMaker } from "./take-maker";
import {
  stepTheater,
  theaterReducer,
  theaterStepped,
  type FlowEvent,
} from "./theater-session-slice";

const at = (x: number): Pose => ({
  position: [x, 1.5, 0],
  rotation: [0, 0, 0, 1],
});

let nowMs: number;
let page: TheaterPage;
let scene: HeldScene;
let store: ReturnType<typeof makeStore>;
let maker: TakeMaker;
let mic: ReturnType<typeof fakeMicStream> & { close: ReturnType<typeof vi.fn> };
const openMic = vi.fn();
const outputDevice = vi.fn();
const said = { begun: vi.fn(), ended: vi.fn(), warned: vi.fn() };

const makeStore = () =>
  configureStore({ reducer: { theater: theaterReducer } });
const theater = () => store.getState().theater;
const state = () => theater().session.state;
function step(event: FlowEvent): boolean {
  const { refusal } = stepTheater(theater(), event);
  store.dispatch(theaterStepped(event));
  return refusal === null;
}

beforeEach(async () => {
  vi.clearAllMocks();
  nowMs = 50_000;
  vi.spyOn(performance, "now").mockImplementation(() => nowMs);
  vi.stubGlobal("MediaRecorder", FakeRecorder);
  page = theaterBed().page();
  scene = await openLast(page);
  store = makeStore();
  mic = { ...fakeMicStream(), close: vi.fn() };
  openMic.mockImplementation(() =>
    Promise.resolve({
      stream: mic.stream,
      close: mic.close,
      health: () => ({
        processing: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: false,
        },
      }),
    }),
  );
  outputDevice.mockResolvedValue("phone");
  const context = new FakeAudioContext() as unknown as AudioContext;
  maker = createTakeMaker({
    device: { openMic, outputDevice },
    log: page.log,
    isProcessed: true,
    context: () => context,
    scene: () => scene,
    step,
    session: () => theater().session,
    sizeOf: () => ({ sizeM: 1.7, headM: 1.36 }),
    ...said,
  });
  step({ type: "enter ar" });
  step({ type: "place" });
  step({ type: "choose", actorId: "king", headS: 0 });
});
afterEach(() => {
  maker.interrupt("the test is over");
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** A frame every 100 ms for `seconds`, the phone sliding along x. */
function run(seconds: number, known = true): void {
  for (let i = 0; i < Math.round(seconds * 10); i++) {
    nowMs += 100;
    const pose = known ? at(nowMs / 1000) : null;
    maker.frame({ timeMs: nowMs, dt: 0.1, pose });
  }
}
const until = (wanted: string) =>
  vi.waitFor(() => expect(state()).toBe(wanted));
/** Up to the take: the tap, the count, the recorder. */
async function begin(): Promise<void> {
  await maker.record(0);
  run(3);
  await until("recording");
}
const draft = () => theater().document.draft;

describe("before a take", () => {
  it("opens the microphone, counts from three and only then records", async () => {
    await maker.record(2);
    expect(state()).toBe("countdown");
    expect(openMic).toHaveBeenCalledWith(true);
    expect(maker.leftS()).toBe(3);
    run(2.9);
    expect(maker.leftS()).toBeCloseTo(0.1);
    expect(state()).toBe("countdown");
    // Nothing is on the disk before somebody is recorded.
    expect(page.steps.some((s) => s.includes("take-start"))).toBe(false);
    run(0.1);
    await until("recording");
    expect(theater().session.headS).toBe(2);
    await vi.waitFor(() =>
      expect(logged(page, "microphone")).toMatchObject([
        {
          echoCancellation: true,
          autoGainControl: false,
          outputDevice: "phone",
        },
      ]),
    );
  });

  it("stands the figure where the phone is as the count ends", async () => {
    // Why this test matters: the person walks to the mark during the count.
    // A stand taken at its start puts every later second of the take beside
    // the place it was acted at.
    await maker.record(0);
    run(3);
    const ended = nowMs / 1000;
    await until("recording");
    run(1);
    FakeRecorder.last.slice([1]);
    const { takeId } = theater().session;
    const stored = await scene.read(takeId!);
    expect(stored!.start.stand).toEqual({
      surfaceY: 0,
      startPoint: [ended, 0],
    });
  });

  it("waits with the take for a phone that does not know its place", async () => {
    await maker.record(0);
    run(4, false);
    expect(state()).toBe("countdown");
    expect(maker.leftS()).toBeCloseTo(-1);
    run(0.1);
    await until("recording");
  });

  it("is called off by a tap, with the microphone closed", async () => {
    await maker.record(0);
    run(1);
    maker.cancel();
    expect(state()).toBe("ready");
    expect(mic.close).toHaveBeenCalled();
    run(5);
    expect(state()).toBe("ready");
  });

  it("says so when the microphone is refused, and can be asked again", async () => {
    openMic.mockRejectedValueOnce(new DOMException("no", "NotAllowedError"));
    await maker.record(0);
    expect(state()).toBe("ready");
    expect(said.ended).toHaveBeenCalledWith(
      expect.stringMatching(/not allowed/),
    );
    expect(logged(page, "permission")).toEqual([
      { kind: "permission", name: "microphone", answer: "NotAllowedError" },
    ]);
    await begin();
  });

  it("does not start a count behind the person's back", async () => {
    // Why this test matters: the phone may be locked while the browser still
    // asks for the microphone; nobody is there when the answer comes.
    const asked = maker.record(0);
    maker.interrupt("The page was left.");
    await asked;
    expect(state()).toBe("ready");
    expect(mic.close).toHaveBeenCalled();
    expect(said.ended).toHaveBeenCalledWith("The page was left.");
  });

  it.each([
    ["an interrupt", () => maker.interrupt("The page was left."), "ready"],
    ["the end of AR", () => maker.arEnded(), "not-in-ar"],
    [
      "a microphone that ends",
      () => mic.track.dispatchEvent(new Event("ended")),
      "ready",
    ],
  ])("stops the count at %s", async (_name, happens, then) => {
    await maker.record(0);
    run(1);
    happens();
    expect(state()).toBe(then);
    expect(mic.close).toHaveBeenCalled();
    expect(theater().session.micOpen).toBe(false);
    expect(draft()).toBe(null);
  });

  it("leaves no take behind when it is stopped while the files are made", async () => {
    page.holdOf = /start/;
    await maker.record(0);
    run(3);
    await vi.waitFor(() => expect(page.steps.at(-1)).toMatch(/start/));
    maker.interrupt("The page was left.");
    page.release();
    await vi.waitFor(() =>
      expect(logged(page, "take cancelled")).toHaveLength(1),
    );
    expect(state()).toBe("ready");
    expect(draft()).toBe(null);
  });

  it("says why no take begins when the disk is full", async () => {
    page.failOf = /start/;
    await maker.record(0);
    run(3);
    await until("ready");
    expect(said.warned).toHaveBeenCalledWith(expect.stringMatching(/room/));
    expect(mic.close).toHaveBeenCalled();
    page.failOf = null;
    await begin();
  });
});

describe("a take", () => {
  it("ends where the thumb came down, not where the hold was long enough", async () => {
    await begin();
    run(4);
    maker.press();
    run(0.5);
    expect(state()).toBe("recording");
    expect(maker.held()).toBeCloseTo(0.5 / 0.6);
    run(0.1);
    expect(state()).toBe("reviewing");
    expect(draft()!.lengthS).toBeCloseTo(4);
  });

  it("goes on when the thumb lets go too early", async () => {
    await begin();
    run(1);
    maker.press();
    run(0.5);
    maker.release();
    run(1);
    expect(state()).toBe("recording");
    expect(maker.held()).toBe(0);
  });

  it("ends by itself after three minutes", async () => {
    await begin();
    run(179.9);
    expect(state()).toBe("recording");
    expect(maker.ranS()).toBeCloseTo(179.9);
    run(0.2);
    expect(state()).toBe("reviewing");
    expect(draft()!.lengthS).toBeCloseTo(180);
  });

  it("ends after three minutes also when no frame comes any more", async () => {
    // Why this test matters: AR may stop drawing under a system message
    // while the recorder runs on.
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      await begin();
      nowMs += 181_000;
      vi.advanceTimersByTime(1000);
      expect(state()).toBe("reviewing");
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    [
      "the page is left",
      () => maker.interrupt("The page was left."),
      "recovering",
      "The page was left.",
    ],
    ["AR ends", () => maker.arEnded(), "not-in-ar", null],
    [
      "the microphone ends",
      () => mic.track.dispatchEvent(new Event("ended")),
      "recovering",
      "The microphone was taken away.",
    ],
    [
      "the recorder fails",
      () =>
        FakeRecorder.last.dispatchEvent(
          Object.assign(new Event("error"), { error: new Error("x") }),
        ),
      "recovering",
      "The recorder stopped.",
    ],
  ])("is safe up to there when %s", async (_name, happens, then, reason) => {
    await begin();
    run(2);
    FakeRecorder.last.slice([1]);
    FakeRecorder.last.onStop = [2];
    happens();
    expect(state()).toBe(then);
    expect(draft()!.lengthS).toBeCloseTo(2);
    expect(said.warned.mock.calls).toEqual(reason === null ? [] : [[reason]]);
    await maker.finished();
    await scene.save(draft()!.takeId);
    const stored = await scene.read(draft()!.takeId);
    expect(stored).toMatchObject({ isWhole: true, voiceChunks: 2 });
    expect(mic.close).toHaveBeenCalled();
    expect(theater().session.micOpen).toBe(false);
  });

  it("gives the length the files hold when the clock stood still", async () => {
    // Why this test matters: the strip, the scene and the files must agree on
    // how long a take is, and only the storage sees that a clock is broken.
    await begin();
    const heldMs = nowMs;
    run(3);
    FakeRecorder.last.slice([1]);
    nowMs = heldMs;
    maker.interrupt("The page was left.");
    const stored = await scene.read(draft()!.takeId);
    expect(draft()!.lengthS).toBe(stored!.lengthS);
    expect(draft()!.lengthS).toBeCloseTo(3);
  });

  it("lets the next one begin only when the last one is all there", async () => {
    await begin();
    run(1);
    FakeRecorder.last.isDead = true;
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    try {
      maker.press();
      run(0.6);
      step({ type: "retake" });
      const next = maker.record(0);
      await Promise.resolve();
      expect(openMic).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(2000);
      await next;
      expect(openMic).toHaveBeenCalledTimes(2);
      expect(state()).toBe("countdown");
      expect(theater().session.micOpen).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
