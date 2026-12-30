/**
 * Why these tests matter: a weak stretch shown as if it were good, or a
 * refusal that sends a person looking for the wrong fault, is what makes them
 * give up on a walk that took an hour to make.
 */
import { describe, expect, it } from "vitest";

import {
  lookOf,
  TROUBLE_OF_FILE,
  TROUBLE_OF_STRETCH,
  TROUBLES,
} from "./viewer-words.js";

describe("what a stretch is called", () => {
  it("never passes a stretch nobody judged for a good one", () => {
    const inFile = { splat: "a.ply" };
    expect(lookOf({ ...inFile, verdict: null }, true)).toBe("weak");
    expect(lookOf({ ...inFile, verdict: "good" }, true)).toBe("good");
    expect(lookOf({ ...inFile, verdict: "good" }, false)).toBe("refused");
    expect(lookOf({ ...inFile, verdict: "good", splat: null }, false)).toBe(
      "missing",
    );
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
