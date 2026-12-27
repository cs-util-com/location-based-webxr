/**
 * Why these tests matter: this is where a file that is not there is told
 * apart from one the disk does not give. The first means "nothing recorded",
 * the second must never be taken for it.
 */
import { MockOPFSDirectoryHandle } from "gps-plus-slam-app-framework/test-utils/browser-mocks";
import { describe, expect, it } from "vitest";
import { deviceSceneFiles, sceneFilesIn } from "./scene-files";

const files = () => sceneFilesIn(new MockOPFSDirectoryHandle("theater"));

describe("the files of a scene", () => {
  it("are read back as they were written last, folders and all", async () => {
    const disk = files();
    await disk.write("a/b/one.txt", "first, and longer");
    await disk.write("a/b/one.txt", "second");
    await disk.write("a/two.bin", new Blob([new Uint8Array([1, 2])]));
    expect(await (await disk.read("a/b/one.txt"))?.text()).toBe("second");
    expect((await disk.read("a/two.bin"))?.size).toBe(2);
    expect(await disk.list("")).toEqual({ folders: ["a"], files: [] });
    expect(await disk.list("a")).toEqual({
      folders: ["b"],
      files: ["two.bin"],
    });
  });

  // Why this test matters: a page asks for the scene of a phone that never
  // recorded one. A folder made by the question would look like a scene.
  it("are none where nothing was written, and asking makes no folder", async () => {
    const disk = files();
    await disk.write("a/one.txt", "x");
    expect(await disk.read("b/one.txt")).toBeNull();
    expect(await disk.read("a/two.txt")).toBeNull();
    expect(await disk.read("a/one.txt/deeper")).toBeNull();
    expect(await disk.list("b/c")).toEqual({ folders: [], files: [] });
    await disk.remove("b/c");
    expect((await disk.list("")).folders).toEqual(["a"]);
  });

  it("are deleted one by one or with their folder", async () => {
    const disk = files();
    await disk.write("a/b/one.txt", "x");
    await disk.write("a/b/two.txt", "x");
    await disk.remove("a/b/one.txt");
    expect((await disk.list("a/b")).files).toEqual(["two.txt"]);
    await disk.remove("a");
    expect((await disk.list("")).folders).toEqual([]);
  });

  // Why this test matters: see the head of this file.
  it("reject when the disk fails", async () => {
    const root = new MockOPFSDirectoryHandle("theater");
    root.getDirectoryHandle = () =>
      Promise.reject(new DOMException("bad sector", "NotReadableError"));
    const disk = sceneFilesIn(root);
    await expect(disk.read("a/one.txt")).rejects.toThrow("bad sector");
    await expect(disk.list("a")).rejects.toThrow("bad sector");
    await expect(disk.remove("a/one.txt")).rejects.toThrow("bad sector");
    await expect(disk.write("a/one.txt", "x")).rejects.toThrow("bad sector");
  });
});

describe("the files of this device", () => {
  it("lie in a folder of their own", async () => {
    const root = new MockOPFSDirectoryHandle("root");
    const disk = await deviceSceneFiles({
      getDirectory: () => Promise.resolve(root),
    });
    await disk.write("a/one.txt", "x");
    expect((await sceneFilesIn(root).list("theater/a")).files).toEqual([
      "one.txt",
    ]);
  });

  // Why this test matters: a person who is told nothing would record for
  // nobody. A private window and an old browser fail in different ways.
  it.each([
    ["no storage", undefined],
    ["no private files", {}],
    [
      "a private window",
      {
        getDirectory: () =>
          Promise.reject(new DOMException("denied", "SecurityError")),
      },
    ],
  ])("are refused in words to show with %s", async (_name, storage) => {
    await expect(deviceSceneFiles(storage)).rejects.toThrow(
      "cannot keep recordings",
    );
  });
});
