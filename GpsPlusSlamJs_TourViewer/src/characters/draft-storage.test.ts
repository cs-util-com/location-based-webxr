/**
 * Why these tests matter: two pages write the same unfinished character. The
 * one that knows only its description must not take the rest of it away.
 */
import { describe, expect, it } from "vitest";

import { memoryStorage } from "../test-support/memory-storage.js";
import {
  keepDescription,
  keepDraft,
  storedDescription,
  storedDraft,
} from "./draft-storage.js";
import { freshDraft } from "./maker-draft.js";

const KEY = "characters:maker-draft";

describe("the description of the unfinished character", () => {
  it("is the one that was written on the other page, and goes back there", () => {
    const storage = memoryStorage();
    const draft = { ...freshDraft(), desc: "a fox", copiedAt: 5, name: "Pip" };
    keepDraft({ ...draft, step: 2, maxStep: 2 }, storage);
    expect(storedDescription(storage)).toBe("a fox");
    keepDescription("a fox", storage);
    expect(storedDraft(storage)).toMatchObject({ copiedAt: 5 });
    keepDescription("a red fox", storage);
    expect(storedDraft(storage)).toMatchObject({
      ...{ desc: "a red fox", name: "Pip", step: 2, maxStep: 2 },
      // The prompt that was copied had other words.
      copiedAt: 0,
    });
  });

  // Why: the words of a finished character would describe the next one, and
  // its id would mark the next one as saved.
  it("is empty once that character was saved", () => {
    const storage = memoryStorage();
    keepDraft({ ...freshDraft(), desc: "a fox", savedId: "x" }, storage);
    expect(storedDescription(storage)).toBe("");
    keepDescription("a bear", storage);
    expect(storedDraft(storage)).toMatchObject({ desc: "a bear", savedId: "" });
  });

  it("is empty for a broken text, and nothing throws without a storage", () => {
    const storage = memoryStorage();
    storage.setItem(KEY, "{");
    expect(storedDescription(storage)).toBe("");
    expect(storedDescription(null)).toBe("");
    // Whoever writes has to know, to go on with the words that it has.
    expect(keepDescription("a", storage)).toBe(true);
    storage.isFull = true;
    expect(keepDescription("a", storage)).toBe(true);
    expect(keepDescription("b", storage)).toBe(false);
    expect(keepDescription("a", null)).toBe(false);
  });
});
