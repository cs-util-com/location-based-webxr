import { describe, expect, it } from "vitest";

import { textKey } from "./text-key";

describe("textKey", () => {
  // Why this test matters: the keys are stored on visitors' phones, so a
  // changed rule would lose every walk kept there. FNV-1a's published
  // values for "" and "a".
  it("is the length and the text's FNV-1a hash", () => {
    expect(textKey("")).toBe("0:811c9dc5");
    expect(textKey("a")).toBe("1:e40c292c");
  });

  it("tells texts of one length apart, by their order too", () => {
    expect(new Set(["ab", "ba", "aa", "bb"].map(textKey)).size).toBe(4);
  });
});
