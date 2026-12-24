import { mulberry32 } from "gps-plus-slam-app-framework/utils/mulberry32";
import { describe, expect, it } from "vitest";
import {
  cut,
  findKnock,
  findSilentRuns,
  levelDb,
  measureDeficit,
  measureLeak,
} from "./audio-measures";
import type { Sound } from "../../theater/mic-recorder";

const RATE = 48_000;

/** Even noise of `peak`, `seconds` long. */
function noise(seconds: number, peak: number, seed = 1): Float32Array {
  const random = mulberry32(seed);
  return Float32Array.from(
    { length: Math.round(seconds * RATE) },
    () => (random() * 2 - 1) * peak,
  );
}

const sound = (samples: Float32Array): Sound => ({ samples, rate: RATE });

function addTone(
  samples: Float32Array,
  hz: number,
  amplitude: number,
): Float32Array {
  return samples.map(
    (v, i) => v + amplitude * Math.sin((2 * Math.PI * hz * i) / RATE),
  );
}

describe("levelDb", () => {
  // Why this test matters: the speech margin is a difference of two of
  // these; a tenth of the amplitude must be 20 dB less.
  it("is 20 dB lower for a tenth of the amplitude", () => {
    const loud = levelDb(sound(noise(1, 0.5)))!;
    const quiet = levelDb(sound(noise(1, 0.05)))!;
    expect(loud - quiet).toBeCloseTo(20, 4);
  });

  it("has a level for silence and none for nothing", () => {
    // Why this test matters: a dead microphone gives zeros; minus infinity
    // would not survive the JSON file.
    expect(levelDb(sound(new Float32Array(100)))).toBe(-120);
    expect(levelDb(sound(new Float32Array(0)))).toBeNull();
  });
});

describe("cut", () => {
  it("stays inside the recording", () => {
    // Why this test matters: a run ended early asks for parts that were
    // never recorded; they must come back empty, not wrap round.
    const one = sound(noise(1, 0.1));
    expect(cut(one, 0.25, 0.5).samples).toHaveLength(RATE / 4);
    expect(cut(one, 0.9, 5).samples).toHaveLength(RATE / 10);
    expect(cut(one, 2, 3).samples).toHaveLength(0);
    expect(cut(one, -1, 0.5).samples).toHaveLength(RATE / 2);
  });
});

describe("findSilentRuns", () => {
  // Why this test matters: a hole longer than one 20 ms sound frame is how a
  // recorder that lost something looks.
  it("finds a hole of 45 ms and leaves one of 15 ms", () => {
    const samples = noise(1, 0.1);
    samples.fill(0, 0.2 * RATE, 0.245 * RATE);
    samples.fill(0, 0.6 * RATE, 0.615 * RATE);
    const runs = findSilentRuns(sound(samples), 1e-5, 20);
    expect(runs.count).toBe(1);
    expect(runs.longestMs).toBeCloseTo(45, 0);
  });

  it("does not count the silence before the first sound and after the last", () => {
    // Why this test matters: every file starts with a few empty
    // milliseconds; they would fail every phone.
    const samples = noise(1, 0.1);
    samples.fill(0, 0, 0.1 * RATE);
    samples.fill(0, 0.9 * RATE);
    expect(findSilentRuns(sound(samples), 1e-5, 20).count).toBe(0);
  });
});

describe("measureDeficit", () => {
  // Why this test matters: a constant deficit is a late start, which a fixed
  // shift repairs; a growing one is lost sound, which nothing repairs.
  it("tells a late start from a loss", () => {
    const late = [10, 20, 60].map((s) => ({
      wallMs: s * 1000,
      decodedMs: s * 1000 - 90,
    }));
    const losing = [10, 20, 60].map((s) => ({
      wallMs: s * 1000,
      decodedMs: s * 990,
    }));
    expect(measureDeficit(late).growthMs).toBe(0);
    expect(measureDeficit(losing).growthMs).toBe(500);
  });

  it("needs two marks to see growth", () => {
    // Why this test matters: one mark read as "no growth" would be a pass
    // nobody measured.
    expect(measureDeficit([{ wallMs: 10, decodedMs: 9 }]).growthMs).toBeNull();
    expect(measureDeficit([]).growthMs).toBeNull();
  });
});

describe("findKnock", () => {
  // Why this test matters: the knock's time is one half of the shift between
  // sound and motion, so it must be the beginning, not the loudest moment.
  it("finds where a knock begins, within a millisecond", () => {
    const samples = noise(2, 0.003);
    const start = Math.round(1.234 * RATE);
    for (let i = 0; i < 0.05 * RATE; i++) {
      samples[start + i]! +=
        0.8 *
        Math.sin((2 * Math.PI * 180 * (i + 20)) / RATE) *
        Math.exp(-i / (0.01 * RATE));
    }
    const knock = findKnock(sound(samples))!;
    expect(knock.atS).toBeCloseTo(1.234, 2);
    expect(Math.abs(knock.atS - 1.234)).toBeLessThan(0.001);
    expect(knock.overFloorDb).toBeGreaterThan(30);
  });

  it("finds none in even noise, in silence, or in nothing", () => {
    // Why this test matters: a take nobody knocked in must be left out of
    // the mean.
    expect(findKnock(sound(noise(1, 0.1)))).toBeNull();
    expect(findKnock(sound(new Float32Array(RATE)))).toBeNull();
    expect(findKnock(sound(new Float32Array(0)))).toBeNull();
  });
});

describe("measureLeak", () => {
  const TONES = [620, 1240];

  // Why this test matters: this decides whether a speaker may play while the
  // microphone records. A tone's level is its RMS: amplitude over root two.
  it("reads the loudest tone against the silent room", () => {
    const room = sound(noise(3, 0.01, 2));
    let heard = noise(3, 0.01, 3);
    heard = addTone(heard, 1240, 0.1);
    const leak = measureLeak(room, sound(heard), TONES)!;
    expect(leak.toneDb).toBeCloseTo(20 * Math.log10(0.1 / Math.SQRT2), 1);
    expect(leak.overRoomDb).toBeGreaterThan(20);
    expect(leak.overRoomAtPitchDb).toBeGreaterThan(leak.overRoomDb);
  });

  // Why this test matters: a hum of the room at one pitch may be louder than
  // the speaker; the tone beside it would still spoil the recording.
  it("finds the tone that stands out, not the hum that was there before", () => {
    const hum = (seed: number): Float32Array =>
      addTone(noise(3, 0.001, seed), 620, 0.1);
    const leak = measureLeak(
      sound(hum(2)),
      sound(addTone(hum(3), 1240, 0.03)),
      TONES,
    )!;
    expect(leak.overRoomAtPitchDb).toBeGreaterThan(20);
    expect(leak.toneDb).toBeCloseTo(20 * Math.log10(0.03 / Math.SQRT2), 0);
  });

  it("reads a room without the tones as covered", () => {
    // Why this test matters: the same noise twice must never read as a leak.
    const leak = measureLeak(
      sound(noise(3, 0.01, 2)),
      sound(noise(3, 0.01, 3)),
      TONES,
    )!;
    expect(leak.overRoomDb).toBeLessThan(0);
    expect(Math.abs(leak.overRoomAtPitchDb)).toBeLessThan(3);
  });

  it("has no answer when the run ended before the tones", () => {
    // Why this test matters: "no leak" and "not measured" must differ.
    expect(
      measureLeak(sound(noise(1, 0.01)), sound(new Float32Array(0)), TONES),
    ).toBeNull();
  });
});
