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
import type { Joint } from "../theater-document";
import type { FigureLead, LeadFacts } from "./figure-lead";
import type { LedFrame } from "./led-track";
import type { HeldScene } from "./scene-store";
import type { MicHealth } from "./mic-recorder";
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
const said = {
  begun: vi.fn(),
  ended: vi.fn(),
  cutOff: vi.fn(),
  muted: vi.fn(),
};
/** The surface below a small figure, and who plays along. */
const surfaceY = vi.fn<() => number | null>();
const floored = vi.fn();
const goesOnFrom = vi.fn<Parameters<typeof createTakeMaker>[0]["goesOnFrom"]>();
const jointAt = vi.fn<(...at: unknown[]) => Joint | null>();
const ready = vi.fn();
const runUp = vi.fn<(headS: number, leadS: number) => number | null>();
const heardS = vi.fn<() => number | null>();
const hush = vi.fn();
let context: FakeAudioContext;
let sizeM: number;
let mutes: Pick<MicHealth, "timesMuted" | "mutedAtEnd">;
const health = vi.fn();

const lead = vi.fn<FigureLead["step"]>();
const anew = vi.fn<FigureLead["anew"]>();
const facts = vi.fn<FigureLead["facts"]>();
const FACTS: LeadFacts = {
  ...{ standsOn: "mesh", meshAgeS: 0.5 },
  ...{ surfaceS: 0.2, surfaceFrom: "hit" },
};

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
      health,
    }),
  );
  mutes = { timesMuted: 0, mutedAtEnd: false };
  health.mockImplementation(() => ({
    processing: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: false,
    },
    ...mutes,
  }));
  outputDevice.mockResolvedValue("phone");
  surfaceY.mockReturnValue(0.45);
  goesOnFrom.mockReturnValue(null);
  jointAt.mockReturnValue(null);
  ready.mockResolvedValue(undefined);
  runUp.mockReturnValue(null);
  heardS.mockReturnValue(null);
  hush.mockReturnValue(undefined);
  lead.mockReturnValue(null);
  facts.mockReturnValue(FACTS);
  sizeM = 1.7;
  context = new FakeAudioContext();
  maker = createTakeMaker({
    device: { openMic, outputDevice },
    log: page.log,
    isProcessed: true,
    context: () => context as unknown as AudioContext,
    scene: () => scene,
    step,
    session: () => theater().session,
    sizeOf: () => ({ sizeM, headM: 0.8 * sizeM }),
    goesOnFrom,
    jointAt,
    surfaceY,
    floored,
    ready,
    runUp,
    heardS,
    hush,
    lead: { step: lead, anew, facts },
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

/** One frame, `ms` after the last one. */
function frame(ms: number, known = true): void {
  nowMs += ms;
  const pose = known ? at(nowMs / 1000) : null;
  maker.frame({ timeMs: nowMs, dt: ms / 1000, pose });
}
/** A frame every 100 ms for `seconds`, the phone sliding along x. */
function run(seconds: number, known = true): void {
  for (let i = 0; i < Math.round(seconds * 10); i++) frame(100, known);
}
/** Others play along: heard `delayS` after they were asked to. */
function playAlong(delayS: number): void {
  runUp.mockImplementation((headS, leadS) => {
    const sinceMs = nowMs;
    heardS.mockImplementation(
      () => headS - leadS + Math.max(0, (nowMs - sinceMs) / 1000 - delayS),
    );
    return leadS + delayS;
  });
  hush.mockImplementation(() => void heardS.mockReturnValue(null));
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

/** The figure as it is led at a second of the page's clock. */
const ledAt = (timeMs: number): LedFrame => ({
  ...{ feet: [timeMs / 1000, 0.6, 0], groundY: 0.45 },
  ...{ doing: "carried", yaw: 0.5, squash: 0 },
});

describe("a take whose figure is led", () => {
  const second = (n: number): void => {
    run(1);
    FakeRecorder.last.slice([n]);
  };
  const stored = async () => {
    await maker.finished();
    return (await scene.read(draft()!.takeId))!;
  };

  it("has its way beside the movement of the phone, frame by frame", async () => {
    sizeM = 0.3;
    lead.mockImplementation((timeMs) => ledAt(timeMs));
    await begin();
    // From the count on, or it would stand there only as the take begins.
    expect(lead.mock.calls.length).toBeGreaterThan(25);
    second(0);
    second(1);
    maker.press();
    run(0.7);
    expect(draft()).toMatchObject({ isLed: true });
    const { start, led, track } = await stored();
    expect(start.isLed).toBe(true);
    expect(led!.isShort).toBe(false);
    expect(led!.track.times).toEqual(track.times);
    led!.track.frames.forEach(({ feet }, i) =>
      expect(feet[0]).toBeCloseTo(track.poses[i]!.position[0], 3),
    );
  });

  // Why this test matters: a person of a metre and more is played from inside.
  it.each([
    [1, true],
    [1.7, true],
    [0.3, false],
  ])(
    "is none for a figure of %d m, or when nobody leads (%s)",
    async (m, is) => {
      sizeM = m;
      if (is) lead.mockImplementation((timeMs) => ledAt(timeMs));
      await begin();
      second(0);
      maker.interrupt("enough");
      expect(draft()).not.toHaveProperty("isLed");
      const take = await stored();
      expect(take.start).not.toHaveProperty("isLed");
      expect(take).not.toHaveProperty("led");
      // Who is not led is not asked for either.
      expect(lead.mock.calls.length > 0).toBe(!is);
    },
  );

  it("stands where the figure is in its first frame, and is joined from there", async () => {
    // Why this test matters: this is what a later take goes on from, and what
    // says whether the figure was acted where it had been put. By the rule for
    // a carried one both would be off by as far as the hand is from there.
    sizeM = 0.3;
    lead.mockImplementation((timeMs) => ledAt(timeMs));
    await begin();
    const x = nowMs / 1000;
    const stand = { surfaceY: 0.45, startPoint: [x, 0] };
    expect(jointAt).toHaveBeenLastCalledWith(at(x), stand, ledAt(nowMs));
    second(0);
    maker.interrupt("enough");
    expect((await stored()).start.stand).toEqual(stand);
    expect(surfaceY).not.toHaveBeenCalled();
  });

  // Why this test matters: who is told of a missing surface looks for one.
  it.each([
    ["mesh", true],
    ["hit", true],
    ["floor", false],
  ] as const)("says that it stands on the %s", async (standsOn, isFound) => {
    sizeM = 0.3;
    facts.mockReturnValue({ ...FACTS, standsOn });
    lead.mockImplementation((timeMs) => ledAt(timeMs));
    await begin();
    expect(logged(page, "surface")).toMatchObject([{ isFound }]);
    expect(floored).toHaveBeenCalledTimes(isFound ? 0 : 1);
  });

  it("begins its way anew with each count", async () => {
    // Why this test matters: else the figure sets off from where the count
    // that failed had left it.
    sizeM = 0.3;
    playAlong(0.05);
    await maker.record(4);
    expect(anew).toHaveBeenCalledTimes(1);
    run(3);
    frame(400);
    expect(logged(page, "counted again")).toHaveLength(1);
    expect(anew).toHaveBeenCalledTimes(2);
  });

  it("tells the log how it went", async () => {
    // Why this test matters: how warm and how late a phone is, only its log
    // says.
    sizeM = 0.3;
    lead.mockImplementation((timeMs) => ledAt(timeMs));
    await begin();
    second(0);
    facts.mockReturnValue({ ...FACTS, meshAgeS: 0.1 });
    second(1);
    maker.interrupt("enough");
    const [entry, ...more] = logged(page, "take led");
    expect(more).toEqual([]);
    expect(entry).toMatchObject({
      ...{ takeId: draft()!.takeId, standsOn: "mesh" },
      ...{ meshAgeAtStartS: 0.5, meshAgeAtEndS: 0.1 },
      ...{ surfaceS: 0.2, surfaceFrom: "hit" },
    });
    // Ten in each second: the one at the very start ends no span.
    expect(entry!["framesPerS"]).toBeCloseTo(10, 5);
  });

  it.each([
    [
      "throws",
      () => {
        throw new Error("no room");
      },
    ],
    ["is no number", () => ({ ...ledAt(0), yaw: NaN })],
  ])(
    "is carried when its first frame %s, with all of the voice",
    async (_, first) => {
      // Why this test matters: the lines are spoken once. They are worth more
      // than how the figure moved.
      sizeM = 0.3;
      lead.mockImplementation(first);
      await begin();
      second(0);
      second(1);
      maker.press();
      run(0.7);
      const take = await stored();
      expect(take).toMatchObject({ isWhole: true, voiceChunks: 2 });
      expect(take.start).not.toHaveProperty("isLed");
      expect(take.start.stand.surfaceY).toBe(0.45);
      expect(take.start.stand.startPoint[1]).toBeCloseTo(-0.4);
      expect(logged(page, "take led")).toEqual([]);
    },
  );

  it("goes on when it cannot be led any more, and says so once", async () => {
    // Why this test matters: this runs in every frame of a recording. What
    // breaks in it must not cost the voice.
    sizeM = 0.3;
    lead.mockImplementation((timeMs) => ledAt(timeMs));
    await begin();
    second(0);
    lead.mockImplementation(() => {
      throw new Error("no room");
    });
    second(1);
    second(2);
    maker.interrupt("enough");
    const take = await stored();
    expect(take).toMatchObject({ isWhole: true, voiceChunks: 3 });
    expect(take.led!.isShort).toBe(true);
    expect(take.led!.track.times.at(-1)).toBeCloseTo(1, 1);
    expect(logged(page, "error")).toMatchObject([{ where: "lead a figure" }]);
  });
});

describe("before a take", () => {
  it("opens the microphone, counts from three and only then records", async () => {
    await maker.record(2);
    expect(state()).toBe("countdown");
    expect(openMic).toHaveBeenCalledWith(true);
    expect(maker.leftS()).toBe(3);
    run(2.9);
    expect(maker.leftS()).toBeCloseTo(0.1);
    expect(state()).toBe("countdown");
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

  it("says from its first second on which take it goes on from", async () => {
    // Why this test matters: the page may be gone in the next moment. What it
    // leaves behind has to be offered as what it is.
    const joint: Joint = { shift: [1, 0, 2], turn: 0.5, around: [3, 4] };
    goesOnFrom.mockImplementation((headS) => ({
      ...{ continuesId: `from-${headS}`, leftAtS: headS - 1 },
    }));
    jointAt.mockReturnValue(joint);
    await maker.record(2);
    run(3);
    await until("recording");
    const [phone, stand] = jointAt.mock.lastCall!;
    expect(phone).toEqual(at(nowMs / 1000));
    expect(theater().session.joint).toEqual(joint);
    run(1);
    FakeRecorder.last.slice([1]);
    const { start } = (await scene.read(theater().session.takeId!))!;
    expect(start).toMatchObject({
      ...{ continuesId: "from-2", leftAtS: 1, joint, stand },
    });
  });

  it("does not record a take that cannot be joined, and lets go", async () => {
    // Why this test matters: a throw in a frame of AR would leave the
    // microphone open, and the count at 0 for good.
    jointAt.mockImplementation(() => {
      throw new Error("no joint");
    });
    await maker.record(0);
    run(3.1);
    expect(state()).toBe("ready");
    expect(mic.close).toHaveBeenCalled();
    expect(said.cutOff).toHaveBeenCalled();
  });

  it.each([
    ["on the bench below it", 0.45, 0.45],
    ["on a step below the stage", -0.2, -0.2],
    ["on the floor where nothing is seen", null, 0],
  ])("stands a small figure %s", async (_where, seen, stood) => {
    // Why this test matters: a squirrel acted on a bench and played back on
    // the floor below it is another scene, and the take says it for good.
    sizeM = 0.3;
    surfaceY.mockReturnValue(seen);
    await begin();
    const ended = nowMs / 1000;
    run(1);
    FakeRecorder.last.slice([1]);
    const { takeId } = theater().session;
    const { stand } = (await scene.read(takeId!))!.start;
    expect(stand.surfaceY).toBe(stood);
    expect(stand.startPoint[0]).toBeCloseTo(ended);
    expect(stand.startPoint[1]).toBeCloseTo(-0.4);
    expect(floored.mock.calls).toEqual(seen === null ? [[takeId]] : []);
    expect(logged(page, "surface")).toEqual([
      { kind: "surface", takeId, isFound: seen !== null },
    ]);
  });

  it("asks for no surface under a figure as large as a person", async () => {
    await begin();
    expect(surfaceY).not.toHaveBeenCalled();
    expect(floored).not.toHaveBeenCalled();
  });

  it("waits with the count until the others can be played", async () => {
    // Why this test matters: a king whose voice comes a second late leaves
    // the jester to answer nobody.
    let done = (): void => undefined;
    ready.mockReturnValue(new Promise<void>((resolve) => (done = resolve)));
    const asked = maker.record(0);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(state()).toBe("ready");
    done();
    await asked;
    expect(state()).toBe("countdown");
  });

  it("has the files ready before it counts", async () => {
    // Why this test matters: a disk that takes its time after the count would
    // begin the take behind the others, who play already.
    page.holdOf = /start/;
    const asked = maker.record(4);
    await vi.waitFor(() => expect(page.steps.at(-1)).toMatch(/start/));
    run(5);
    expect(state()).toBe("ready");
    expect(runUp).not.toHaveBeenCalled();
    page.release();
    await asked;
    expect(state()).toBe("countdown");
    expect(maker.leftS()).toBe(3);
  });

  it("lets the others play ahead, and begins at the second that is heard", async () => {
    // Why this test matters: a take whose second 0 is not the second the
    // person heard is out of step with the others for good.
    playAlong(0.25);
    context.outputLatency = 0.18;
    await maker.record(4);
    expect(runUp).toHaveBeenCalledExactlyOnceWith(4, 3);
    // It counts from three, although the sound takes a moment to come out.
    expect(maker.leftS()).toBe(3);
    run(3.2);
    expect(state()).toBe("countdown");
    run(0.1);
    expect(state()).toBe("recording");
    const { takeId } = theater().session;
    const [entry, ...more] = logged(page, "recorder started");
    expect(more).toEqual([]);
    expect(entry).toMatchObject({ takeId, outputLatencyS: 0.18 });
    expect(entry!["offsetS"]).toBeCloseTo(0.05, 6);
    // What the take says of itself is the second it was meant for.
    maker.interrupt("The page was left.");
    expect(draft()!.startS).toBe(4);
    expect(runUp).toHaveBeenCalledOnce();
  });

  it("logs no distance beside nobody", async () => {
    await begin();
    expect(logged(page, "recorder started")).toMatchObject([{ offsetS: null }]);
  });

  it.each([
    ["a frame that comes too late", () => frame(400), 0.35],
    ["a sound that stopped", () => run(0.6), null],
  ])("counts again after %s", async (_, happens, offsetS) => {
    // Why this test matters: the take says which second it began at. A voice
    // that began at another one answers too early for good.
    playAlong(0.05);
    await maker.record(4);
    run(3);
    if (offsetS === null) heardS.mockReturnValue(3.9);
    happens();
    expect(state()).toBe("countdown");
    expect(FakeRecorder.last?.state).not.toBe("recording");
    expect(maker.leftS()).toBe(3);
    expect(hush).toHaveBeenCalledOnce();
    expect(runUp.mock.calls).toEqual([
      [4, 3],
      [4, 3],
    ]);
    expect(logged(page, "counted again")).toMatchObject([{ isLost: false }]);
    run(3.1);
    expect(state()).toBe("recording");
    const [entry] = logged(page, "recorder started");
    expect(entry!["offsetS"]).toBeCloseTo(0.05, 6);
    // The files of the first count serve the second one.
    expect(logged(page, "take started")).toHaveLength(1);
  });

  it("stops and counts again when the phone is lost as it should begin", async () => {
    // Why this test matters: a take without a first pose has no place, and
    // the others do not wait for one.
    playAlong(0.05);
    await maker.record(4);
    run(3);
    run(2, false);
    expect(state()).toBe("countdown");
    expect(hush).toHaveBeenCalledOnce();
    expect(runUp).toHaveBeenCalledOnce();
    expect(maker.leftS()).toBeLessThan(-1.5);
    expect(logged(page, "counted again")).toMatchObject([{ isLost: true }]);
    run(0.1);
    expect(runUp).toHaveBeenCalledTimes(2);
    expect(maker.leftS()).toBe(3);
    run(3.1);
    expect(state()).toBe("recording");
  });

  it("counts on while the phone is lost and found before the end", async () => {
    playAlong(0.05);
    await maker.record(4);
    run(1, false);
    run(2.1);
    expect(state()).toBe("recording");
    expect(runUp).toHaveBeenCalledOnce();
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

  it.each([
    ["an interrupt", () => maker.interrupt("The page was left.")],
    ["a tap", () => maker.cancel()],
    [
      "a microphone that ends",
      () => mic.track.dispatchEvent(new Event("ended")),
    ],
  ])("leaves no take behind at %s while it counts", async (_, stop) => {
    await maker.record(0);
    run(1);
    stop();
    await vi.waitFor(() =>
      expect(logged(page, "take cancelled")).toHaveLength(1),
    );
    await vi.waitFor(() => expect(page.steps.at(-1)).toMatch(/^remove/));
    expect(state()).toBe("ready");
    expect(draft()).toBe(null);
  });

  it.each([
    [
      "an interrupt",
      () => maker.interrupt("The page was left."),
      "The page was left.",
    ],
    [
      "a microphone that ends",
      () => mic.track.dispatchEvent(new Event("ended")),
      "The microphone was taken away.",
    ],
    ["the end of AR", () => maker.arEnded(), null],
  ])(
    "leaves no take behind at %s while the files are made",
    async (_, stop, reason) => {
      page.holdOf = /start/;
      const asked = maker.record(0);
      await vi.waitFor(() => expect(page.steps.at(-1)).toMatch(/start/));
      stop();
      expect(mic.close).toHaveBeenCalledOnce();
      expect(theater().session.micOpen).toBe(false);
      expect(said.ended.mock.calls).toEqual(reason === null ? [] : [[reason]]);
      page.release();
      await asked;
      await vi.waitFor(() =>
        expect(logged(page, "take cancelled")).toHaveLength(1),
      );
      expect(state()).not.toBe("countdown");
      expect(draft()).toBe(null);
    },
  );

  it("says why no take begins when the disk is full", async () => {
    page.failOf = /start/;
    await maker.record(0);
    // Known before the person has walked to the mark.
    expect(state()).toBe("ready");
    expect(said.ended).toHaveBeenCalledWith(expect.stringMatching(/room/));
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

  it("keeps the movement to its end when a finger only taps", async () => {
    // Why this test matters: a tap that calls off a count comes here, too. A
    // take whose movement ends at a tap has a whole voice and a figure that
    // stands still, and nothing says so.
    await begin();
    run(1);
    maker.press();
    run(0.1);
    maker.release();
    maker.cancel();
    expect(state()).toBe("recording");
    run(3);
    FakeRecorder.last.slice([1]);
    maker.press();
    run(0.6);
    expect(state()).toBe("reviewing");
    expect(draft()!.lengthS).toBeCloseTo(4.1);
    const { track } = (await scene.read(draft()!.takeId))!;
    expect(track.times.at(-1)).toBeGreaterThanOrEqual(draft()!.lengthS);
    expect(track.times.length).toBeGreaterThan(40);
  });

  it.each([400, 500, 600, 700, 800, 900, 1000, 1100, 1200])(
    "is as long as at the press when the next frame comes %i ms later",
    async (ms) => {
      // Why this test matters: the phone moves on while the thumb rests. A
      // slow frame must not make that look like a clock that stood still, or
      // the hold becomes a part of the take.
      await begin();
      run(4);
      maker.press();
      nowMs += ms;
      maker.frame({ timeMs: nowMs, dt: ms / 1000, pose: at(0) });
      expect(state()).toBe(ms < 600 ? "recording" : "reviewing");
      run(0.2);
      expect(state()).toBe("reviewing");
      expect(draft()!.lengthS).toBeCloseTo(4);
      expect(logged(page, "clock broken")).toEqual([]);
    },
  );

  it.each([200, 900, 1200, 5000])(
    "is three minutes long when the frame that ends it comes %i ms late",
    async (ms) => {
      // Why this test matters: the same slow frame, at the longest take.
      await begin();
      run(179.9);
      nowMs += ms;
      maker.frame({ timeMs: nowMs, dt: ms / 1000, pose: at(0) });
      expect(state()).toBe("reviewing");
      expect(draft()!.lengthS).toBe(180);
      expect(logged(page, "clock broken")).toEqual([]);
    },
  );

  it("is as long as its movement at the press when the clock stood still", async () => {
    // Why this test matters: what is left out for a slow frame must not hide
    // a clock that really stood still.
    await begin();
    const heldMs = nowMs;
    run(3);
    const seenMs = nowMs;
    nowMs = heldMs;
    maker.press();
    nowMs = heldMs + 600;
    maker.frame({ timeMs: seenMs + 600, dt: 0.6, pose: at(0) });
    expect(state()).toBe("reviewing");
    expect(draft()!.lengthS).toBeCloseTo(3);
    expect(logged(page, "clock broken")).toHaveLength(1);
  });

  it.each([
    [1, false],
    [2, true],
  ])(
    "says that the microphone was silent, muted %i times and at the end %s",
    async (timesMuted, mutedAtEnd) => {
      // Why this test matters: a phone call mutes the microphone and ends
      // nothing. The person hears that they were not recorded only when they
      // listen, and by then they may have kept the take.
      await begin();
      const beganMs = nowMs;
      run(2);
      mutes = { timesMuted, mutedAtEnd };
      health.mockClear();
      mic.close.mockImplementation(() => expect(health).toHaveBeenCalled());
      expect(state()).toBe("recording");
      maker.press();
      run(0.6);
      const { takeId } = draft()!;
      expect(health).toHaveBeenCalledExactlyOnceWith(beganMs);
      expect(said.muted).toHaveBeenCalledExactlyOnceWith(takeId);
      expect(logged(page, "take mutes")).toEqual([
        { kind: "take mutes", takeId, timesMuted, mutedAtEnd },
      ]);
      await maker.finished();
      expect(mic.close).toHaveBeenCalled();
    },
  );

  it("says nothing of a microphone that heard all of it, but logs that", async () => {
    await begin();
    run(1);
    maker.interrupt("The page was left.");
    expect(said.muted).not.toHaveBeenCalled();
    expect(logged(page, "take mutes")).toMatchObject([
      { timesMuted: 0, mutedAtEnd: false },
    ]);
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
    expect(said.cutOff.mock.calls).toEqual(reason === null ? [] : [[reason]]);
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
    expect(draft()!.lengthS).toBe(stored!.recordedS);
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

  it("lets the next one begin when the last microphone goes meanwhile", async () => {
    // Why this test matters: the next take waits for the last slice of this
    // one. Called off without a word, it leaves the page at "Opening the
    // microphone", where no tap does anything.
    await begin();
    run(1);
    FakeRecorder.last.isDead = true;
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    try {
      maker.press();
      run(0.6);
      step({ type: "retake" });
      const next = maker.record(0);
      mic.track.dispatchEvent(new Event("ended"));
      await vi.advanceTimersByTimeAsync(2000);
      await next;
      expect(said.ended).toHaveBeenCalledTimes(2);
      expect(state()).toBe("countdown");
      expect(said.cutOff).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
