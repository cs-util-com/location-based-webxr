/**
 * Why these tests matter: a description is a paragraph that somebody thought
 * about, and a browser may still have one from a page that kept more with it.
 */
import { describe, expect, it } from "vitest";

import { memoryStorage } from "../test-support/memory-storage.js";
import { keepDescription, storedDescription } from "./draft-storage.js";

const KEY = "characters:maker-draft";
/** As a browser may have it: an unfinished character with all its steps. */
const OLD = {
  ...{ step: 2, maxStep: 2, desc: "a fox", copiedAt: 5, leftAt: 7 },
  ...{ choice: "drawn", name: "Pip", savedId: "", savedName: "", failure: "" },
  ...{ cut: { whiteTol: 28 }, ground: "meadow", leftOut: [] },
};

describe("the description of the next character", () => {
  it("is the one that was kept with an unfinished character", () => {
    const storage = memoryStorage();
    storage.setItem(KEY, JSON.stringify(OLD));
    expect(storedDescription(storage)).toBe("a fox");
    expect(keepDescription("a red fox", storage)).toBe(true);
    expect(storedDescription(storage)).toBe("a red fox");
  });

  // Why: with that page a character was finished when it was saved. Now each
  // picture is saved as it is opened, and the words stay for another try.
  it("is empty once that character was saved", () => {
    const storage = memoryStorage();
    storage.setItem(KEY, JSON.stringify({ ...OLD, savedId: "x" }));
    expect(storedDescription(storage)).toBe("");
    keepDescription("a bear", storage);
    expect(storedDescription(storage)).toBe("a bear");
  });

  it("is empty for a broken text, and nothing throws without a storage", () => {
    const storage = memoryStorage();
    for (const broken of ["{", "null", "[]", '{"desc":5}']) {
      storage.setItem(KEY, broken);
      expect(storedDescription(storage)).toBe("");
    }
    expect(storedDescription(null)).toBe("");
    // Whoever writes has to know, to go on with the words that it has.
    expect(keepDescription("a", storage)).toBe(true);
    storage.isFull = true;
    expect(keepDescription("a", storage)).toBe(true);
    expect(keepDescription("b", storage)).toBe(false);
    expect(keepDescription("a", null)).toBe(false);
  });
});
