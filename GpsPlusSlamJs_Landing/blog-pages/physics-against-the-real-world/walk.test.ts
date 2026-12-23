import { describe, expect, it } from "vitest";

import { depthColor, depthPicture, knownAt, phoneAt, recordWalk } from "./walk";

// Why these tests matter: two scenes show this recording. The first one tells
// the reader that gaps close on the way, the second one replays it, so it has
// to grow from start to end and be the same in every run.

const recording = await recordWalk(0.16, () => Promise.resolve());

describe("recordWalk", () => {
  it("starts with one view and knows more at every stop", () => {
    const known = [0, 0.25, 0.5, 0.75, 1].map((u) => knownAt(recording, u));
    expect(known[0]).toBeGreaterThan(100);
    expect(known[4]).toBe(recording.order.length);
    for (const [i, n] of known.slice(1).entries()) {
      expect(n).toBeGreaterThan(known[i]!);
    }
  });

  it("is the same every time", async () => {
    const again = await recordWalk(0.16, () => Promise.resolve());
    expect(again.order).toEqual(recording.order);
  });
});

describe("depthPicture", () => {
  it("measures a distance in every pixel from the first viewpoint", () => {
    const out = new Float32Array(16 * 12);
    depthPicture(phoneAt(0), 16, 12, out);
    const measured = [...out].filter((t) => t > 0.3 && t < 6);
    expect(measured.length).toBeGreaterThan(150);
  });
});

describe("depthColor", () => {
  it("runs from butter yellow to the dark and stays there", () => {
    expect(depthColor(0.1)).toEqual([255, 232, 150]);
    expect(depthColor(9)).toEqual([44, 22, 34]);
    expect(depthColor(Infinity)).toEqual([44, 22, 34]);
  });
});
