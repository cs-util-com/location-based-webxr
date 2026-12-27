import { describe, expect, it } from "vitest";
import { mulberry32 } from "gps-plus-slam-app-framework/utils/mulberry32";
import { findPitch, trackPitch } from "./pitch";
import { makeSpeech, type MadeSpeech } from "./test-support/made-speech";

/** How far each vowel is from its pitch, as a part of it, and what is found in
 *  the middle of everything else, where 0 is right. */
function heard(samples: Float32Array, speech: MadeSpeech) {
  const { f0, hop } = trackPitch(samples, speech.rate);
  const middle = ({ from, to }: { from: number; to: number }) =>
    (from + to) >> 1;
  const at = (n: number): number => f0[Math.round(n / hop)]!;
  return {
    off: Math.max(
      ...speech.vowels.map((v) =>
        Math.abs(at(middle(v)) / v.pitchAt(middle(v)) - 1),
      ),
    ),
    others: [...speech.consonants, ...speech.pauses].map((p) => at(middle(p))),
  };
}

describe("the pitch of a recording", () => {
  // Why this test matters: the resonances and the roughness hang on it; half
  // or double the pitch makes another voice of it.
  it.each([90, 120, 160, 200, 250])(
    "follows a falling voice from %i Hz and leaves hiss and pauses out",
    (f0) => {
      const speech = makeSpeech({ f0, fall: 0.12 });
      const { off, others } = heard(speech.samples, speech);
      expect(off).toBeLessThan(0.01);
      expect(others).toEqual(others.map(() => 0));
      const { hz } = findPitch(speech.samples, speech.rate);
      expect(hz).toBeGreaterThan(0.87 * f0);
      expect(hz).toBeLessThan(1.01 * f0);
    },
  );

  // Why this test matters: a kitchen hums and hisses. The noise is 25 dB below
  // the voice, about what a phone hears at arm's length.
  it.each([90, 140, 220])(
    "follows a voice of %i Hz through noise, and hears no voice in the noise",
    (f0) => {
      const speech = makeSpeech({ f0, fall: 0.12 });
      const random = mulberry32(3);
      const noisy = speech.samples.map((v) => v + 0.012 * (2 * random() - 1));
      const { off, others } = heard(noisy, speech);
      expect(off).toBeLessThan(0.02);
      expect(others).toEqual(others.map(() => 0));
    },
  );

  // Why this test matters: roughness flutters with these marks; a missing one
  // is a hiccup, a doubled one a rattle.
  it.each([
    [90, 48000],
    [160, 44100],
    [250, 16000],
  ])("marks every period of a voice of %i Hz at %i samples", (f0, rate) => {
    const speech = makeSpeech({ f0, rate });
    const { stretches } = findPitch(speech.samples, rate);
    expect(stretches).toHaveLength(speech.vowels.length);
    stretches.forEach((marks, i) => {
      const { from, to } = speech.vowels[i]!;
      const period = rate / f0;
      const soft = 0.01 * rate;
      for (let k = 1; k < marks.length; k++) {
        const [last, mark] = [marks[k - 1]!, marks[k]!];
        const off = Math.abs((mark - last) / period - 1);
        // Where a vowel fades in and out, a mark is looked for within a
        // quarter of a period.
        const isInside = last > from + soft && mark < to - soft;
        expect(off).toBeLessThan(isInside ? 0.02 : 0.25);
      }
      // All of the vowel but its softest edges.
      expect(marks[0]! - from).toBeLessThan(0.04 * rate);
      expect(to - marks.at(-1)!).toBeLessThan(0.04 * rate);
    });
  });

  // Why this test matters: a take in which nobody speaks is a take.
  it("is 0 where there is no voice at all", () => {
    for (const length of [0, 1, 50, 20000]) {
      expect(findPitch(new Float32Array(length), 48000)).toEqual({
        hz: 0,
        stretches: [],
      });
    }
  });
});
