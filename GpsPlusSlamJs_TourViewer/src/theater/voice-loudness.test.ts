/**
 * Why these tests matter: the mouth is the only sign of which figure speaks.
 * One that stays shut looks like a broken take, and one that flaps through
 * the pauses looks like a toy.
 */
import { mulberry32 } from "gps-plus-slam-app-framework/utils/mulberry32";
import { describe, expect, it } from "vitest";
import type { Sound } from "./mic-recorder";
import { measureVoice, mouthOf } from "./voice-loudness";

const RATE = 8_000;
/** Syllables a second of the made-up speech. */
const SYLLABLES = 4;

/** Whether somebody speaks at `t`: phrases of 1.5 s, half a second between. */
const speaks = (t: number): boolean => t % 2 < 1.5;

/**
 * Speech-like: a buzz at 120 Hz whose loudness swells with every syllable, in
 * phrases with pauses, over the noise of a room. `level` is its peak.
 */
function speech(level: number, seconds = 8, noise = 0.004): Sound {
  const random = mulberry32(3);
  const samples = Float32Array.from({ length: seconds * RATE }, (_, i) => {
    const t = i / RATE;
    const hum = (random() * 2 - 1) * noise;
    if (!speaks(t)) return hum * level;
    const swell = Math.abs(Math.sin(Math.PI * SYLLABLES * (t % 2)));
    // A few overtones: a voice has tops far above its average.
    const buzz = [1, 2, 3, 5]
      .map((n) => Math.sin(2 * Math.PI * 120 * n * t) / 4)
      .reduce((a, b) => a + b, 0);
    return level * (swell * buzz + hum);
  });
  return { samples, rate: RATE };
}

/** The share of the time for which each picture is shown. */
function shares(sound: Sound, when: (t: number) => boolean) {
  const voice = measureVoice(sound)!;
  const seen = { idle: 0, "talk-a": 0, "talk-b": 0 };
  let all = 0;
  for (let t = 0.05; t < sound.samples.length / sound.rate; t += 1 / 60) {
    if (!when(t)) continue;
    all += 1;
    seen[mouthOf(voice.at(t))] += 1;
  }
  return {
    idle: seen.idle / all,
    half: seen["talk-a"] / all,
    wide: seen["talk-b"] / all,
  };
}

describe("the mouth", () => {
  // The phone's own gain control, the distance to the mouth and a whisper
  // move the level by more than a factor of ten. From a peak of 0.02 to full
  // scale the mouth must do the same.
  it.each([0.02, 0.05, 0.2, 0.65, 1])(
    "opens and shuts with the syllables of a voice that peaks at %s",
    (level) => {
      const talking = shares(speech(level), speaks);
      expect(talking.wide).toBeGreaterThan(0.3);
      expect(talking.half).toBeGreaterThan(0.15);
      expect(talking.idle).toBeGreaterThan(0.03);
      expect(talking.idle).toBeLessThan(0.35);
    },
  );

  it("is shut in the pauses", () => {
    // Away from a phrase's edges, where the step holds both.
    const inPause = (t: number): boolean => t % 2 > 1.55 && t % 2 < 1.95;
    expect(shares(speech(0.5), inPause).idle).toBe(1);
  });

  it("still opens after a bump that is far louder than the voice", () => {
    // Why this test matters: a finger on the microphone at the start of a
    // take sets the highest peak of all.
    const sound = speech(0.1);
    sound.samples.fill(1, 100, 140);
    expect(shares(sound, speaks).wide).toBeGreaterThan(0.3);
  });

  it("stays shut for a room in which nobody speaks", () => {
    const random = mulberry32(5);
    const samples = Float32Array.from(
      { length: 4 * RATE },
      () => (random() * 2 - 1) * 0.008,
    );
    const seen = shares({ samples, rate: RATE }, () => true);
    expect(seen.idle).toBe(1);
  });

  it("stays open through one long sung note", () => {
    // Why this test matters: a note has no syllables, as the hum of a room
    // has none; only its loudness tells them apart.
    const samples = Float32Array.from(
      { length: 4 * RATE },
      (_, i) => 0.1 * Math.sin((2 * Math.PI * 220 * i) / RATE),
    );
    expect(shares({ samples, rate: RATE }, () => true).wide).toBe(1);
  });

  it("is shut before and after the recording", () => {
    const voice = measureVoice(speech(0.5))!;
    expect(voice.at(-1)).toBe(0);
    expect(voice.at(99)).toBe(0);
    expect(voice.at(Number.NaN)).toBe(0);
  });
});

describe("the loudness it is played with", () => {
  it("brings every voice to the same peak", () => {
    for (const level of [0.05, 0.9]) {
      const sound = speech(level);
      const peak = Math.max(...sound.samples.map(Math.abs));
      expect(measureVoice(sound)!.gain * peak).toBeCloseTo(0.65, 5);
    }
  });

  it("is none for a recording without a voice", () => {
    expect(
      measureVoice({ samples: new Float32Array(800), rate: RATE }),
    ).toBeNull();
    expect(
      measureVoice({ samples: new Float32Array(0), rate: RATE }),
    ).toBeNull();
  });
});
