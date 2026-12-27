/**
 * Why these tests matter: whoever drew a character looks for it here. A
 * library that could not be opened once must not stay shut until the page is
 * loaded again.
 */
import { describe, expect, it, vi } from "vitest";
import { createCharacterLibrary } from "../characters/character-library";
import { memoryLibraryStore } from "../characters/test-support/memory-library-store";
import { createSavedCharacters } from "./saved-characters";

const frames = new Blob(["frames"]);
async function library() {
  const made = createCharacterLibrary(memoryLibraryStore());
  const request = { steady: true, describedAs: "", frames, image: frames };
  const { libraryId } = await made.save({ ...request, name: "Ada" });
  return { made, libraryId };
}

describe("the characters of this device", () => {
  it("are listed with their names, and give their sheet", async () => {
    const { made, libraryId } = await library();
    const saved = createSavedCharacters(() => Promise.resolve(made));
    expect(await saved.list()).toEqual([{ id: libraryId, name: "Ada" }]);
    expect(await (await saved.framesOf(libraryId)).text()).toBe("frames");
    await expect(saved.framesOf("c0")).rejects.toThrow();
  });

  it("are asked for again after they could not be opened", async () => {
    const { made } = await library();
    const open = vi
      .fn<() => Promise<typeof made>>()
      .mockRejectedValueOnce(new Error("no storage"))
      .mockResolvedValue(made);
    const saved = createSavedCharacters(open);
    await expect(saved.list()).rejects.toThrow("no storage");
    expect(await saved.list()).toHaveLength(1);
    await saved.list();
    expect(open).toHaveBeenCalledTimes(2);
  });
});
