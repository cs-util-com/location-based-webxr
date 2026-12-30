import { expect, it, vi } from "vitest";

import { inMemory } from "./file-in-memory.js";

// Why this test matters: a run is recognised later by its file. A copy with
// another name or time would be another recording.
it("gives the same file, with its name and time", async () => {
  const file = new File(["walk"], "a.zip", {
    ...{ type: "application/zip", lastModified: 1234 },
  });
  const copy = (await inMemory(file)) as File;
  expect(copy).not.toBe(file);
  expect(await copy.text()).toBe("walk");
  expect([copy.name, copy.type, copy.lastModified]).toEqual([
    ...["a.zip", "application/zip", 1234],
  ]);
});

// Why this test matters: a long recording in memory would take from a phone
// what the training needs, and a file that went away must still be refused in
// words by its reader.
it("leaves a large file and an unreadable one alone", async () => {
  const large = new Blob(["12345"]);
  const read = vi.spyOn(large, "arrayBuffer");
  expect(await inMemory(large, 4)).toBe(large);
  expect(read).not.toHaveBeenCalled();
  const gone = new Blob(["1"]);
  vi.spyOn(gone, "arrayBuffer").mockRejectedValue(new Error("gone"));
  expect(await inMemory(gone)).toBe(gone);
});
