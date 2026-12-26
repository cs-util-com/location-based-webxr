import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { BASE_RATE, countSounds, isRateKnown, pausesS, rateOf, secondsOf, wordsOf } from "./pace.js";

describe("the estimated time of a line", () => {
  // Why this test matters: the estimate is this count; a wrong count makes
  // every silent line and every lit word wrong.
  it("counts groups of vowels, and a word without any as one", () => {
    expect(countSounds("Who has taken my crown?")).toBe(6);
    expect(countSounds("Hmm. Pst!")).toBe(2);
    expect(countSounds("")).toBe(0);
  });

  it("is the groups by six a second, plus the written pauses", () => {
    expect(secondsOf("Who has taken my crown?")).toBeCloseTo(6 / BASE_RATE);
    expect(secondsOf("One. (pause) Two.")).toBeCloseTo(3 / BASE_RATE + 1);
    expect(secondsOf("One. (pause 2.5) Two.")).toBeCloseTo(3 / BASE_RATE + 2.5);
  });

  // Why this test matters: a slow speaker needs more time for the words, not
  // longer pauses.
  it("stretches the words with the person's rate, never the pauses", () => {
    expect(secondsOf("One. (pause) Two.", 3)).toBeCloseTo(3 / 3 + 1);
  });

  // Why this test matters: words that end before or after their line would
  // light up all at once, or never.
  it("lays the words end to end over the whole line, whatever is written", () => {
    const word = fc.constantFrom("crown", "a", "hmm", "(pause)", "(pause 0.5)", "nut.", "squirrel");
    fc.assert(
      fc.property(fc.array(word, { minLength: 1 }), fc.double({ min: 2, max: 10, noNaN: true }), (parts, rate) => {
        const text = parts.join(" ");
        const words = wordsOf(text, rate);
        let at = 0;
        for (const w of words) {
          expect(w.fromS).toBeCloseTo(at);
          expect(w.toS).toBeGreaterThan(w.fromS);
          at = w.toS;
        }
        expect(at).toBeCloseTo(secondsOf(text, rate));
        expect(words.filter((w) => w.isPause).length > 0).toBe(pausesS(text) > 0);
      }),
    );
  });
});

describe("the person's own rate", () => {
  const said = (sounds, seconds) => ({ sounds, seconds });

  // Why this test matters: one hasty first line must not set the pace.
  it("stays at six until three own lines were heard", () => {
    expect(rateOf([])).toBe(BASE_RATE);
    expect(rateOf([said(12, 4), said(12, 4)])).toBe(BASE_RATE);
    expect(rateOf([said(12, 4), said(12, 4), said(12, 4)])).toBeCloseTo(3);
  });

  // Why this test matters: the page tells people their own pace; it must not
  // call the six its first guess is made of theirs.
  it("is known only from lines somebody can have spoken", () => {
    const real = [said(12, 3), said(12, 3)];
    expect(isRateKnown([...real, said(12, 0.2)])).toBe(false);
    expect(isRateKnown([...real, said(12, 3)])).toBe(true);
  });

  it("weighs a long line more than a short one", () => {
    expect(rateOf([said(30, 10), said(6, 1), said(6, 1)])).toBeCloseTo(42 / 12);
  });

  // Why this test matters: a line that was tapped away after one word would
  // otherwise make all that follow run at a speed nobody can speak.
  it("leaves out what nobody can have spoken", () => {
    const real = [said(12, 3), said(12, 3), said(12, 3)];
    expect(rateOf([...real, said(12, 0.2), said(12, 60), said(12, 0)])).toBeCloseTo(4);
  });
});
