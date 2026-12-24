/**
 * Why these tests matter: a voice that starts a moment late, or from the
 * wrong second, breaks a scene in which one figure answers another; and the
 * figures move by the same clock.
 */
import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { bufferOf, FakeAudioContext } from "../test-support/theater-audio";
import { SOUND_SETTINGS } from "./hearing";
import { createSceneSound, type VoicePart } from "./scene-sound";

const EARS: Pose = { position: [0, 1.5, 3], rotation: [0, 0, 0, 1] };
const RATE = 100;

/** A take of `lengthS` whose recording lasts `recordedS`. */
const part = (
  startS: number,
  lengthS: number,
  recordedS = lengthS,
): VoicePart => ({
  startS,
  lengthS,
  gain: 2,
  buffer: bufferOf({
    samples: new Float32Array(recordedS * RATE),
    rate: RATE,
  }),
  placeAt: (t) => ({
    position: new Vector3(t, 1.5, 0),
    facing: new Vector3(0, 0, 1),
  }),
});

function bed() {
  const context = new FakeAudioContext();
  const sound = createSceneSound(
    context as unknown as AudioContext,
    SOUND_SETTINGS.b,
  );
  /** When the scene's second `from` is heard. */
  const begins = (): number => context.started[0]!.when;
  return { context, sound, begins };
}

describe("playing a scene", () => {
  it("starts each voice at its own second, on one clock", () => {
    const { context, sound } = bed();
    sound.play([part(0, 4), part(2.5, 3)], 0, 5.5, EARS);
    const [first, second] = context.started;
    expect(first!.when).toBeGreaterThan(context.currentTime);
    expect(second!.when - first!.when).toBeCloseTo(2.5, 6);
    expect([first!.offset, second!.offset]).toEqual([0, 0]);
    expect([first!.duration, second!.duration]).toEqual([4, 3]);
  });

  it("starts in the middle of a voice, and leaves out one that is over", () => {
    const { context, sound } = bed();
    sound.play([part(0, 2), part(1, 6)], 3, 5, EARS);
    expect(context.started).toHaveLength(1);
    expect(context.started[0]).toMatchObject({ offset: 2, duration: 2 });
  });

  it("plays a take only as long as it lasts, not its whole recording", () => {
    // Why this test matters: the take ends where the thumb came down; the
    // recorder ran on until the hold was long enough.
    const { context, sound } = bed();
    sound.play([part(0, 2, 2.6)], 0, 2, EARS);
    expect(context.started[0]!.duration).toBe(2);
  });

  it("starts nothing beyond the end of a recording", () => {
    const { context, sound } = bed();
    sound.play([part(0, 5, 2)], 3, 5, EARS);
    expect(context.started).toHaveLength(0);
    expect(sound.isPlaying()).toBe(true);
  });

  it("shows a take whose voice is not there, and plays the others", () => {
    const { context, sound } = bed();
    sound.play([{ ...part(0, 3), buffer: null }, part(1, 1)], 0, 3, EARS);
    expect(context.started).toHaveLength(1);
  });
});

describe("the scene's clock", () => {
  it("runs with what is heard", () => {
    const { context, sound, begins } = bed();
    context.outputLatency = 0.2;
    sound.play([part(0, 4)], 0, 4, EARS);
    expect(sound.timeS()).toBe(0);
    context.currentTime = begins() + 1.2;
    expect(sound.timeS()).toBeCloseTo(1, 6);
  });

  it.each([
    [0, 0],
    [0.02, 0.02],
    [0.2, 0.2],
    [0.6, 0.6],
    [1, 1],
    [5, 1],
  ])(
    "says how long it takes until it is heard, %s s behind",
    (outputLatency, delayS) => {
      // Why this test matters: a recorder waits this long. Told too little or
      // too much, every later voice lies as much beside those it answers.
      const { context, sound, begins } = bed();
      context.outputLatency = outputLatency;
      const waitS = sound.play([part(0, 4)], 2, 4, EARS);
      const leadS = begins() - context.currentTime;
      expect(leadS).toBeCloseTo(0.05, 6);
      expect(waitS).toBeCloseTo(leadS + delayS, 6);
      context.currentTime += waitS;
      expect(sound.timeS()).toBeCloseTo(2, 6);
      context.currentTime += 0.5;
      expect(sound.timeS()).toBeCloseTo(2.5, 6);
    },
  );

  it("stands still while the phone's sound does", () => {
    // Why this test matters: a call stops the sound output. Figures that go
    // on moving would be ahead of their voices from then on.
    const { context, sound, begins } = bed();
    sound.play([part(0, 4)], 0, 4, EARS);
    context.currentTime = begins() + 1;
    const before = sound.timeS();
    expect(sound.timeS()).toBe(before);
  });

  it("asks a voice for its place only until it is over", () => {
    // Why this test matters: to find it is work for every frame, and in a
    // long scene most voices are over.
    const { context, sound, begins } = bed();
    const asked: number[] = [];
    const first = part(0, 1);
    const placeAt = (t: number) => {
      asked.push(t);
      return first.placeAt(t);
    };
    sound.play([{ ...first, placeAt }, part(0, 4)], 0, 4, EARS);
    context.currentTime = begins() + 0.9;
    asked.length = 0;
    sound.hear(EARS);
    expect(asked).toHaveLength(1);
    context.currentTime = begins() + 1.1;
    sound.hear(EARS);
    expect(asked).toHaveLength(1);
  });

  it("ends at its end, once", () => {
    const { context, sound, begins } = bed();
    sound.play([part(0, 4)], 1, 4, EARS);
    context.currentTime = begins() + 2.9;
    expect(sound.hasEnded()).toBe(false);
    context.currentTime = begins() + 3.1;
    expect(sound.hasEnded()).toBe(true);
    expect(sound.isPlaying()).toBe(false);
    expect(sound.timeS()).toBe(4);
    expect(sound.hasEnded()).toBe(false);
  });

  it("runs on without an end while a take is recorded", () => {
    const { context, sound } = bed();
    sound.play([], 7, Infinity, EARS);
    context.currentTime += 100;
    expect(sound.hasEnded()).toBe(false);
    expect(sound.timeS()).toBeGreaterThan(106);
  });

  it("stays where it was paused, and goes where it is sent", () => {
    const { context, sound, begins } = bed();
    sound.play([part(0, 4)], 0, 4, EARS);
    context.currentTime = begins() + 1.5;
    sound.pause();
    expect(context.started[0]!.stoppedAt).not.toBeNull();
    context.currentTime += 5;
    expect(sound.timeS()).toBeCloseTo(1.5, 6);
    sound.seek(3);
    expect(sound.timeS()).toBe(3);
    sound.seek(-2);
    expect(sound.timeS()).toBe(0);
  });

  it("stops the old voices when it plays anew", () => {
    const { context, sound } = bed();
    sound.play([part(0, 4)], 0, 4, EARS);
    sound.play([part(0, 4)], 1, 4, EARS);
    expect(context.started.map((s) => s.stoppedAt !== null)).toEqual([
      true,
      false,
    ]);
  });
});

it("lets every voice come from where its figure is by now", () => {
  const { context, sound, begins } = bed();
  sound.play([part(0, 4)], 0, 4, EARS);
  const [panner] = context.panners;
  expect(panner!.positionX.value).toBeCloseTo(0, 6);
  context.currentTime = begins() + 2;
  sound.hear(EARS);
  expect(panner!.positionX.value).toBeCloseTo(2, 6);
});
