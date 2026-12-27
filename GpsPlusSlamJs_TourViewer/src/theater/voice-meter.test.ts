/**
 * Where the voice of a line lies on the tape. Measured at the wrong second a
 * line begins with the breath before it, or without its first word.
 */

import { describe, expect, it } from "vitest";
import { createVoiceMeter, framesOf } from "./voice-meter";

const RATE = 48_000;
/** A room at -60 dB, and a voice at -20 dB from second 1 to second 2. */
const soundAt = (s: number): number => {
  const amplitude = s >= 1 && s < 2 ? 0.1 : 0.001;
  return amplitude * (Math.round(s * RATE) % 2 === 0 ? 1 : -1);
};
/** What the browser keeps at second `now`. */
const keptAt = (now: number, samples: Float32Array): void => {
  for (let i = 0; i < samples.length; i++) {
    samples[i] = soundAt(now - (samples.length - i) / RATE);
  }
};
function meterAt(frameS: number) {
  let now = 0;
  const closed: string[] = [];
  const node = (name: string) => ({
    connect: () => undefined,
    disconnect: () => closed.push(name),
  });
  const context = {
    sampleRate: RATE,
    createMediaStreamSource: () => node("source"),
    createAnalyser: () => ({
      ...node("analyser"),
      getFloatTimeDomainData: (samples: Float32Array) => keptAt(now, samples),
    }),
  };
  const meter = createVoiceMeter(
    context as unknown as AudioContext,
    {} as MediaStream,
  )!;
  const readTo = (untilS: number): void => {
    while (now < untilS - 1e-9) {
      now += frameS;
      meter.read(now);
    }
  };
  return { meter, readTo, closed };
}

describe("the loudness of the microphone", () => {
  // Why this test matters: AR draws 60 pictures a second on one phone and 15 on
  // another, and none while the page's timer has to do. The voice lies at the
  // same second on all.
  it.each([1 / 60, 1 / 15, 0.15, 0.25])(
    "finds the voice with a picture every %s s",
    (frameS) => {
      const { meter, readTo } = meterAt(frameS);
      readTo(1.5);
      expect(meter.hears()).toBe(true);
      readTo(3);
      expect(meter.hears()).toBe(false);
      const turn = { beganS: 0, tapS: 3, isAfterVoice: false };
      const { fromS, toS } = meter.voiceIn(turn)!;
      // It keeps 0.15 s before the voice and 0.2 s after it.
      expect(Math.abs(fromS - 0.85)).toBeLessThan(0.05);
      expect(Math.abs(toS - 2.2)).toBeLessThan(0.05);
      expect(meter.voiceIn({ ...turn, beganS: 2.3 })).toBeNull();
    },
  );

  // Why this test matters: a piece that is counted twice makes the voice longer,
  // and a second before the recording is on no tape.
  it("measures each piece once, and none before the start", () => {
    const samples = new Float32Array(4800).fill(0.1);
    expect(framesOf(samples, RATE, 0.05, 0)).toHaveLength(2);
    expect(framesOf(samples, RATE, 5, 4.96)).toHaveLength(2);
    expect(framesOf(samples, RATE, 5, 5)).toEqual([]);
    expect(framesOf(samples, RATE, 5, 0)[0]!.db).toBeCloseTo(-20, 1);
  });

  // Why this test matters: without it a take would not start on a browser that
  // refuses this, though it could be recorded.
  it("is none where the browser refuses it", () => {
    const refuse = (): never => {
      throw new Error("no");
    };
    const context = { createMediaStreamSource: refuse };
    expect(
      createVoiceMeter(context as unknown as AudioContext, {} as MediaStream),
    ).toBeNull();
    const { meter, closed } = meterAt(1);
    meter.close();
    expect(closed).toEqual(["source", "analyser"]);
  });
});
