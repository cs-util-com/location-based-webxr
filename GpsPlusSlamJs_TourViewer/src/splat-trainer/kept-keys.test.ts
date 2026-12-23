import { describe, expect, it } from "vitest";

import {
  contentKeyOf,
  isStretchKey,
  jobRecordKey,
  parseStretchFile,
  RESULT_FORMAT,
  stretchFileKey,
  stretchKeyOf,
  stretchRecordKey,
} from "./kept-keys.js";

describe("stretchKeyOf", () => {
  // Why this test matters: the key decides whether an hour of training is
  // handed back or done again. It must change with whatever makes an old
  // splat wrong here, and with nothing else.
  it("changes with the photos, their order, the trainer and the result format", async () => {
    const base = await stretchKeyOf(["a.jpg", "b.jpg"], "gpu");
    expect(isStretchKey(base)).toBe(true);
    expect(await stretchKeyOf(["a.jpg", "b.jpg"], "gpu", RESULT_FORMAT)).toBe(
      base,
    );
    const others = await Promise.all([
      stretchKeyOf(["b.jpg", "a.jpg"], "gpu"),
      stretchKeyOf(["a.jpg"], "gpu"),
      stretchKeyOf(["a.jpg,b.jpg"], "gpu"),
      stretchKeyOf(["a.jpg", "b.jpg"], "practice"),
      stretchKeyOf(["a.jpg", "b.jpg"], "gpu", RESULT_FORMAT + 1),
    ]);
    expect(new Set([base, ...others]).size).toBe(6);
  });
});

describe("the store keys", () => {
  // Why this test matters: cleaning up and deleting go by what a key names.
  // A key read as the wrong stretch, or a foreign file read as one of ours,
  // would delete somebody's splat.
  it("are read back as what they name, and foreign ones as nothing", () => {
    const stretch = "0".repeat(64);
    const ply = stretchFileKey("local-file:ab", stretch, "x.ply");
    expect(parseStretchFile(ply)).toEqual({
      stretchKey: stretch,
      file: "x.ply",
    });
    expect(parseStretchFile(stretchRecordKey("c", stretch))?.file).toBe(
      "record",
    );
    expect(contentKeyOf(ply)).toBe("local-file:ab");
    expect(contentKeyOf(jobRecordKey("c"))).toBe("c");
    for (const foreign of [
      jobRecordKey("c"),
      `c/${stretch}/x.txt`,
      `c/w1/x.ply`,
      `c/${stretch}/deep/x.ply`,
    ]) {
      expect(parseStretchFile(foreign)).toBeNull();
    }
    expect(contentKeyOf("stray")).toBeNull();
  });
});
