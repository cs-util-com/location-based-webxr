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
import { recordTake, type TakeRecording } from "./take-recording";

const at = (x: number): Pose => ({
  position: [x, 1.5, 0],
  rotation: [0, 0, 0, 1],
});
const START = {
  actorId: "king",
  startS: 4,
  againId: null,
  stand: { surfaceY: 0, startPoint: [1, 2] },
} as const;

let nowMs: number;
let page: TheaterPage;
let scene: HeldScene;

beforeEach(async () => {
  nowMs = 50_000;
  vi.spyOn(performance, "now").mockImplementation(() => nowMs);
  vi.stubGlobal("MediaRecorder", FakeRecorder);
  page = theaterBed().page();
  scene = await openLast(page);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function begin() {
  const track = recordTrack(nowMs, at(0));
  const { stream, track: microphone } = fakeMicStream();
  const onLost = vi.fn();
  const context = new FakeAudioContext();
  const take = await recordTake({
    scene,
    stream,
    context: context as unknown as AudioContext,
    track,
    start: START,
    cue: () => Promise.resolve(),
    onLost,
  });
  return { take, track, onLost, microphone, context };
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
      sliceS: 1,
      mimeType: "audio/webm;codecs=opus",
      baseLatencyS: 0.01,
    });
    expect(await bytesOf(stored!.voice)).toEqual([0, 1]);
    expect(stored!.track.times).toEqual([0, 1, 2]);
  });

  it("counts from the moment the recorder starts, not from the count's end", async () => {
    // Why this test matters: the first file may take its time. The voice's
    // second 0 is the recorder's, and the figure must move with the words.
    page.holdOf = /take-start|start/;
    const track = recordTrack(nowMs, at(0));
    const beginning = recordTake({
      scene,
      stream: fakeMicStream().stream,
      context: new FakeAudioContext() as unknown as AudioContext,
      track,
      start: START,
      cue: () => Promise.resolve(),
      onLost: vi.fn(),
    });
    await vi.waitFor(() =>
      expect(page.steps.some((step) => /start/.test(step))).toBe(true),
    );
    nowMs += 300;
    page.release();
    const take = await beginning;
    act({ track }, 1);
    expect(take.elapsedS()).toBe(1);
    take.end();
    const { times } = (await read(take))!.track;
    expect(times[0]).toBeCloseTo(-0.3, 6);
    expect(times.at(-1)).toBe(1);
  });

  it("ends where it is told, and gives the length of the file", async () => {
    const taken = await begin();
    act(taken, 3);
    expect(taken.take.end({ lengthS: 2.4, trackS: 2.4 })).toBe(2.4);
    // Asked again: a thumb that was too late changes nothing.
    expect(taken.take.end()).toBe(2.4);
    expect((await read(taken.take))!.lengthS).toBe(2.4);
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
  it("leaves nothing behind when it is called off", async () => {
    const { take } = await begin();
    await take.cancel();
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
    await expect(begin()).rejects.toThrow("no");
    expect(page.steps.at(-1)).toMatch(/^remove [^/]+\/[^/]+$/);
  });
});
