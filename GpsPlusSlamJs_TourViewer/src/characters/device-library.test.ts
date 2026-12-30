/**
 * Why this test matters: a library that could not be opened once must not stay
 * closed until the page is loaded again.
 */
import { expect, it } from "vitest";

import { createCharacterLibrary } from "./character-library.js";
import { createDeviceLibrary } from "./device-library.js";
import { memoryLibraryStore } from "./test-support/memory-library-store.js";

it("opens once, and again after a failure", async () => {
  let opened = 0;
  const library = createDeviceLibrary(() =>
    ++opened === 1
      ? Promise.reject(new Error("not now"))
      : Promise.resolve(createCharacterLibrary(memoryLibraryStore())),
  );
  await expect(library()).rejects.toThrow("not now");
  const one = await library();
  expect(await library()).toBe(one);
  expect(opened).toBe(2);
});
