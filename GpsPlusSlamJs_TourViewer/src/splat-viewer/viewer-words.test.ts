/**
 * Why these tests matter: a weak stretch shown as if it were good, or a
 * refusal that sends a person looking for the wrong fault, is what makes them
 * give up on a walk that took an hour to make.
 */
import { describe, expect, it } from "vitest";

import {
  lookOf,
  reasonsOf,
  seamWords,
  tipOf,
  TROUBLE_OF_FILE,
  TROUBLE_OF_STRETCH,
  TROUBLES,
} from "./viewer-words.js";

const stretch = (reasons: string[] = []) => ({
  verdict: "weak" as const,
  reasons,
});

describe("what a stretch is called", () => {
  it("never passes a stretch nobody judged for a good one", () => {
    const inFile = { reasons: [], splat: "a.ply" };
    expect(lookOf({ ...inFile, verdict: null }, true)).toBe("weak");
    expect(lookOf({ ...inFile, verdict: "good" }, true)).toBe("good");
    expect(lookOf({ ...inFile, verdict: "good" }, false)).toBe("refused");
    expect(lookOf({ ...inFile, verdict: "good", splat: null }, false)).toBe(
      "missing",
    );
  });

  it("gives the reasons in plain words, and one this page does not know as it is", () => {
    expect(
      reasonsOf(stretch(["a little blurry", "ran out of time", "rain"])),
    ).toBe("the computer ran out of time, rain");
    // A name every object has is not a known reason.
    expect(reasonsOf(stretch(["constructor"]))).toBe("constructor");
    expect(tipOf(stretch(["rain", "photos far apart"]))).toBe(
      "Walking slower there gives more photos.",
    );
    expect(tipOf(stretch())).toBe("");
  });
});

describe("what is said at a seam", () => {
  const poor = {
    look: "poor" as const,
    stretch: stretch(["photos far apart"]),
  };
  it.each<[string, Parameters<typeof seamWords>, string]>([
    ["warns ahead", ["good", poor, 4.2], "Foggy in 5 m: photos far apart"],
    ["says it there", ["good", poor, 0.3], "Foggy from here: photos far apart"],
    ["and behind", ["good", poor, -2], "Foggy from here: photos far apart"],
    [
      "tells when it gets better, once there",
      ["weak", { look: "good", stretch: stretch() }, -1],
      "Sharp again from here",
    ],
    ["but not before", ["weak", { look: "good", stretch: stretch() }, 3], ""],
    [
      "has nothing to say between two good ones",
      ["good", { look: "good", stretch: stretch() }, 0],
      "",
    ],
  ])("%s", (_what, args, words) => {
    expect(seamWords(...args)).toBe(words);
  });
});

describe("what is said when something is wrong", () => {
  const all = [
    ...Object.values(TROUBLES).flatMap((t) => [t.title, t.text]),
  ].join("\n");

  it("keeps to words a person knows, without an em dash", () => {
    expect(all).not.toMatch(/splat(?!\.zip)|PLY|gaussian|WebGL|\bdB\b|\u2014/i);
  });

  it("has words for every refusal of the reader", () => {
    for (const kind of [
      ...Object.values(TROUBLE_OF_FILE),
      ...Object.values(TROUBLE_OF_STRETCH),
    ]) {
      expect(TROUBLES[kind].text).toMatch(/\.$/);
    }
  });
});
