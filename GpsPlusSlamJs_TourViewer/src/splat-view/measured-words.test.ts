import { describe, expect, it } from "vitest";

import { LINE } from "../test-support/measured-line.js";
import { areaText, segmentText } from "./measured-words.js";

/**
 * Why these tests matter: the person read these words in the Recorder. Another
 * number of digits here would look like another length.
 */
describe("the words on a measured line", () => {
  const [segment] = LINE.segments;
  it.each([
    [{}, "1.87 m ± 3 cm"],
    [{ errorM: 0.031 }, "1.87 m ± 4 cm"],
    [{ lengthM: 9.996, errorM: 1.01 }, "10.0 m ± 1.1 m"],
    [{ lengthM: 1234, errorM: 0.999 }, "1234.0 m ± 100 cm"],
    [{ isUncertain: true as const }, "? 1.87 m"],
  ])("%j is %s", (change, text) => {
    expect(segmentText({ ...segment!, ...change })).toBe(text);
  });

  it("say a size in square metres", () => {
    expect(areaText(0.268)).toBe("0.27 m²");
  });
});
