/**
 * Why these tests matter: this is where a voice and a movement go from the
 * phone into the files. Nobody can act the same take twice, and a phone ends
 * a recording in many ways that nobody asked for.
 */
import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  bytesOf,
  openLast,
  theaterBed,
  type TheaterPage,
} from "../test-support/theater-bed";
import { FakeAudioContext } from "../test-support/theater-audio";
import { FakeRecorder, fakeMicStream } from "../test-support/theater-recorder";
import { recordTrack } from "./pose-track";
import type { HeldScene } from "./scene-store";
import { prepareTake, type TakeRecording } from "./take-recording";

const at = (x: number): Pose => ({
  position: [x, 1.5, 0],
  rotation: [0, 0, 0, 1],
});
const START = {
  actorId: "king",
  startS: 4,
  againId: null,
} as const;
const STAND = { surfaceY: 0, startPoint: [1, 2] } as const;

let nowMs: number;
let bed: ReturnType<typeof theaterBed>;
let page: TheaterPage;
let scene: HeldScene;

beforeEach(async () => {
  nowMs = 50_000;
  vi.spyOn(performance, "now").mockImplementation(() => nowMs);
  vi.stubGlobal("MediaRecorder", FakeRecorder);
  bed = theaterBed();
  page = bed.page();
  scene = await openLast(page);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** The files of a take. */
const prepare = (
  stream = fakeMicStream().stream,
  context = new FakeAudioContext(),
  onLost = vi.fn(),
) =>
  prepareTake({
    scene,
    stream,
    context: context as unknown as AudioContext,
    start: START,
    onLost,
  });
async function begin() {
  const track = recordTrack(nowMs, at(0));
  const { stream, track: microphone } = fakeMicStream();
  const onLost = vi.fn();
  const context = new FakeAudioContext();
  const ready = await prepare(stream, context, onLost);
  const take = ready.begin({ track, stand: STAND });
  return { ready, take, track, onLost, microphone, context };
}
/** Slices of the recorder, a second each, with a frame at each end. */
function act(
  { track }: { track: ReturnType<typeof recordTrack> },
  seconds: number,
): void {
  for (let s = 0; s < seconds; s++) {
    nowMs += 1000;
    track.add(nowMs, at(s + 1));
    FakeRecorder.last.slice([s]);
  }
}
const read = (take: TakeRecording) => scene.read(take.takeId);

describe("recording a take", () => {
  it("writes each slice and the movement so far as they come", async () => {
    const taken = await begin();
    act(taken, 2);
    await scene.saveLog("written behind the slices");
    // Read by another page, after this one is gone.
    const stored = await read(taken.take);
    expect(stored).toMatchObject({ isWhole: false, voiceChunks: 2 });
    expect(stored!.start).toMatchObject({
      ...START,
      stand: STAND,
      sliceS: 1,
      mimeType: "audio/webm;codecs=opus",
      baseLatencyS: 0.01,
    });
    expect(await bytesOf(stored!.voice)).toEqual([0, 1]);
    expect(stored!.track.times).toEqual([0, 1, 2]);
  });

  // Why this test matters: a page can be closed right after the first word.
  it("says how it is joined to the one it goes on from as it begins", async () => {
    const joint = { shift: [1, 0, 2], turn: 0.5, around: [3, 4] } as const;
    const ready = await prepareTake({
      scene,
      stream: fakeMicStream().stream,
      context: new FakeAudioContext() as unknown as AudioContext,
      start: { ...START, continuesId: "take-1" },
      onLost: vi.fn(),
    });
    const track = recordTrack(nowMs, at(0));
    const take = ready.begin({ track, stand: STAND, joint });
    act({ track }, 1);
    expect((await read(take))!.start).toMatchObject({
      continuesId: "take-1",
      joint,
      stand: STAND,
    });
  });

  it("counts from the moment the recorder starts, not from the files", async () => {
    // Why this test matters: the person walks to the mark after the files are
    // there. The voice's second 0 is the recorder's, the figure stands where
    // the phone is by then, and both clocks are read there.
    const context = new FakeAudioContext();
    const earlier = FakeRecorder.last;
    const ready = await prepare(undefined, context);
    expect(FakeRecorder.last).toBe(earlier);
    nowMs += 3000;
    context.currentTime += 3;
    const track = recordTrack(nowMs, at(0));
    const take = ready.begin({ track, stand: STAND });
    act({ track }, 1);
    expect(take.elapsedS()).toBe(1);
    take.end();
    const { start, track: stored } = (await read(take))!;
    expect(stored.times).toEqual([0, 1]);
    expect(start.stand).toEqual(STAND);
    expect(start.clocks).toEqual({ voiceS: 13, poseMs: 53_000 });
  });

  it.each([/write .*start/, /write .*(pose|voice)/])(
    "is no take at a wrong place when the page dies at %s",
    async (failOf) => {
      // Why this test matters: until the count ends nobody knows where the
      // figure stands. A voice beside a place that was made up would be
      // offered by the next page as a take like any other.
      const track = recordTrack(nowMs, at(0));
      const ready = await prepare();
      page.failOf = failOf;
      ready.begin({ track, stand: STAND });
      act({ track }, 2);
      await scene.saveLog("behind the slices").catch(() => undefined);
      page.die();
      const next = await openLast(bed.page());
      expect(next.found).toEqual([]);
      expect(next.unusable).toEqual([
        { takeId: ready.takeId, reason: "empty" },
      ]);
    },
  );

  it("ends where it is told, and gives the length of the file", async () => {
    const taken = await begin();
    act(taken, 3);
    expect(taken.take.end({ recordedS: 2.4, trackS: 2.4 })).toBe(2.4);
    // Asked again: a thumb that was too late changes nothing.
    expect(taken.take.end()).toBe(2.4);
    expect((await read(taken.take))!.recordedS).toBe(2.4);
  });

  it("keeps the last slice, which comes after the end", async () => {
    // Why this test matters: a page that is left ends the take at once; the
    // recorder gives its last second of voice only afterwards.
    const taken = await begin();
    act(taken, 1);
    FakeRecorder.last.onStop = [9];
    taken.take.end();
    await taken.take.finish();
    await scene.save(taken.take.takeId);
    const stored = (await read(taken.take))!;
    expect(await bytesOf(stored.voice)).toEqual([0, 9]);
    expect(stored).toMatchObject({ isWhole: true, voiceChunks: 2 });
  });

  it("waits no longer than two seconds for a recorder that is dead", async () => {
    // Why this test matters: a take that cannot be ended cannot be kept.
    const taken = await begin();
    act(taken, 1);
    FakeRecorder.last.isDead = true;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const over = vi.fn();
      void taken.take.finish().then(over);
      await vi.advanceTimersByTimeAsync(1900);
      expect(over).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(200);
      expect(over).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("says when the microphone is taken away", async () => {
    const taken = await begin();
    taken.microphone.dispatchEvent(new Event("ended"));
    expect(taken.onLost).toHaveBeenCalledExactlyOnceWith("microphone ended");
  });
});

describe("a take that nobody acts", () => {
  it("leaves nothing behind when it never began", async () => {
    const ready = await prepare();
    await ready.cancel();
    expect(await scene.read(ready.takeId)).toBeNull();
    expect(page.steps.at(-1)).toMatch(/^remove [^/]+\/[^/]+$/);
  });

  it("leaves nothing behind when it is called off", async () => {
    const { ready, take } = await begin();
    await ready.cancel();
    expect(await read(take)).toBeNull();
    expect(FakeRecorder.last.state).toBe("inactive");
  });

  it("does not begin when the disk takes no file", async () => {
    // Why this test matters: a full phone is known before the acting.
    page.failOf = /write .*start/;
    await expect(begin()).rejects.toThrow("the disk is full");
  });

  it("leaves nothing behind when the recorder cannot start", async () => {
    vi.stubGlobal(
      "MediaRecorder",
      Object.assign(
        class {
          constructor() {
            throw new DOMException("no", "NotSupportedError");
          }
        },
        { isTypeSupported: () => true },
      ),
    );
    const ready = await prepare();
    const track = recordTrack(nowMs, at(0));
    expect(() => ready.begin({ track, stand: STAND })).toThrow("no");
    await ready.cancel();
    expect(page.steps.at(-1)).toMatch(/^remove [^/]+\/[^/]+$/);
  });
});
