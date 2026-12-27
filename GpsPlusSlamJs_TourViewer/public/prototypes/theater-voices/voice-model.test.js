import { describe, expect, it } from "vitest";

import { follow, pick, RANGES, READY, setPitch, setRough, setSize, startVoice, words } from "./voice-model.js";

const PLAIN = { pitch: 0, size: 0, rough: 0, tremble: 0 };

describe("a character's voice", () => {
  // Why this test matters: a new character sounds like the speaker until told
  // otherwise.
  it("starts unchanged", () => {
    expect(startVoice()).toMatchObject({ ...PLAIN, id: "mine", follows: true });
  });

  // Why this test matters: a high voice from a grown throat sounds wrong, and
  // nobody knows which of two sliders to turn; half is the usual relation.
  it("takes Size along at half of Pitch until Size is touched", () => {
    let voice = setPitch(startVoice(), 8);
    expect(voice).toMatchObject({ pitch: 8, size: 4 });
    voice = setSize(voice, 1);
    expect(voice).toMatchObject({ size: 1, follows: false });
    expect(setPitch(voice, -4)).toMatchObject({ pitch: -4, size: 1 });
    expect(follow(voice)).toMatchObject({ pitch: 8, size: 4, follows: true });
  });

  // Why this test matters: the first touch of Pitch on a ready voice must not
  // make its Size jump.
  it("moves Size by half steps from where a ready voice has it", () => {
    const big = pick(startVoice(), "big");
    expect(setPitch(big, big.pitch + 1).size).toBe(big.size + 0.5);
  });

  // Why this test matters: a voice tuned for minutes must survive a curious tap.
  it("keeps the person's own mix while ready voices are tried", () => {
    const mix = setRough(setPitch(startVoice(), 7), 0.4);
    expect(mix.id).toBe("own");
    const back = pick(pick(mix, "tiny"), "own");
    expect(back).toMatchObject({ pitch: 7, size: 3.5, rough: 0.4, id: "own" });
    expect(pick(mix, "mine")).toMatchObject(PLAIN);
  });

  // Why this test matters: outside the ranges the voice breaks, and the
  // sliders could not show it.
  it("stays within the sliders", () => {
    let voice = setPitch(pick(startVoice(), "tiny"), 99);
    expect(voice.pitch).toBe(RANGES.pitch.max);
    expect(voice.size).toBeLessThanOrEqual(RANGES.size.max);
    voice = setPitch(voice, -99);
    expect(voice.pitch).toBe(RANGES.pitch.min);
    expect(voice.size).toBeGreaterThanOrEqual(RANGES.size.min);
    for (const ready of READY) {
      for (const key of ["pitch", "size", "rough"]) {
        expect(ready[key]).toBeGreaterThanOrEqual(RANGES[key].min);
        expect(ready[key]).toBeLessThanOrEqual(RANGES[key].max);
      }
    }
  });

  // Why this test matters: a slider that shows a number of semitones says
  // nothing to a layman, and each place needs some word.
  it("has a word for every place of every slider", () => {
    for (const [key, { min, max, step }] of Object.entries(RANGES)) {
      for (let v = min; v <= max; v += step) expect(words(key, v)).toMatch(/^[a-z ]+$/i);
    }
  });
});
