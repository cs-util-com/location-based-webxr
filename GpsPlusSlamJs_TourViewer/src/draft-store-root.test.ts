/**
 * Why these tests matter (M6 E2c, the E2c plan review #4): the phone's
 * creator page and the desktop editor open their drafts through this one
 * wrapper. `getDirectory()` can REJECT rather than be absent (a private
 * window, an embedded WebView, an insecure origin), and a draft is a
 * safety net: every way storage is missing must read as "no
 * persistence" (undefined), never as a throw the page did not expect.
 */
import { describe, expect, it } from "vitest";
import { askToKeepStorage, openDraftStore } from "./draft-store-root.js";

describe("openDraftStore", () => {
  it("is undefined without a navigator, without storage, or without the call", async () => {
    expect(await openDraftStore(undefined, "k")).toBeUndefined();
    expect(await openDraftStore({}, "k")).toBeUndefined();
    expect(await openDraftStore({ storage: {} }, "k")).toBeUndefined();
  });

  it("is undefined when the root rejects, or its directory cannot be made", async () => {
    expect(
      await openDraftStore(
        { storage: { getDirectory: () => Promise.reject(new Error("no")) } },
        "k",
      ),
    ).toBeUndefined();
    const refusing = {
      getDirectoryHandle: () => Promise.reject(new Error("quota")),
    } as unknown as FileSystemDirectoryHandle;
    expect(
      await openDraftStore(
        { storage: { getDirectory: () => Promise.resolve(refusing) } },
        "k",
      ),
    ).toBeUndefined();
  });

  it("opens the namespace's directory under drafts/ when the root answers", async () => {
    const asked: string[] = [];
    const directory = {
      getDirectoryHandle: (name: string) => {
        asked.push(name);
        return Promise.resolve(directory);
      },
    } as unknown as FileSystemDirectoryHandle;
    const store = await openDraftStore(
      { storage: { getDirectory: () => Promise.resolve(directory) } },
      "editor:local-file:abc",
    );
    expect(store).toBeDefined();
    expect(asked).toEqual([
      "drafts",
      encodeURIComponent("editor:local-file:abc"),
    ]);
  });
});

/**
 * Why these tests matter: a draft in the origin's private file system is
 * "best effort" storage, which the browser may clear under storage
 * pressure, taking the creator's unsaved work with it. Asking for
 * persistent storage once, when the first draft of the page is written,
 * makes that less likely on both pages; asking at open would ask for a
 * page that never writes, and asking per write would ask again and again.
 * A refusal, a rejection or a browser without the call must change
 * nothing: the draft is written either way and nothing is shown.
 */
describe("persistent storage for the drafts", () => {
  /** A directory whose files take every write. */
  function writableDirectory(): FileSystemDirectoryHandle {
    const directory = {
      getDirectoryHandle: () => Promise.resolve(directory),
      getFileHandle: () =>
        Promise.resolve({
          createWritable: () =>
            Promise.resolve({
              write: () => Promise.resolve(),
              close: () => Promise.resolve(),
              abort: () => Promise.resolve(),
            }),
        }),
    };
    return directory as unknown as FileSystemDirectoryHandle;
  }

  /** A navigator whose `persist` answers `answer` and counts its calls. */
  function navigatorWith(answer: "granted" | "refused" | "rejects" | "none") {
    const asked = { count: 0 };
    const directory = writableDirectory();
    const storage = {
      getDirectory: () => Promise.resolve(directory),
      ...(answer === "none"
        ? {}
        : {
            persist: () => {
              asked.count += 1;
              return answer === "rejects"
                ? Promise.reject(new Error("no"))
                : Promise.resolve(answer === "granted");
            },
          }),
    };
    return { nav: { storage }, asked };
  }

  it("asks once, at the first draft written on the page, not at the open", async () => {
    const { nav, asked } = navigatorWith("granted");
    const store = await openDraftStore(nav, "k");
    expect(asked.count).toBe(0);
    expect(await store?.put("meta", "{}")).toBe(true);
    expect(asked.count).toBe(1);
    expect(await store?.put("object:a", "{}")).toBe(true);
    // Another namespace on the same page (another tour) asks no more.
    const other = await openDraftStore(nav, "editor:k");
    expect(await other?.put("meta", "{}")).toBe(true);
    expect(asked.count).toBe(1);
  });

  it("does not ask for a write that did not persist", async () => {
    const { nav, asked } = navigatorWith("granted");
    const failing = {
      getDirectoryHandle: () => Promise.resolve(failing),
      getFileHandle: () => Promise.reject(new Error("quota")),
    } as unknown as FileSystemDirectoryHandle;
    const store = await openDraftStore(
      {
        storage: {
          ...nav.storage,
          getDirectory: () => Promise.resolve(failing),
        },
      },
      "k",
    );
    expect(await store?.put("meta", "{}")).toBe(false);
    expect(asked.count).toBe(0);
  });

  it("writes the draft alike when the browser refuses, rejects or has no call", async () => {
    for (const answer of ["refused", "rejects", "none"] as const) {
      const { nav, asked } = navigatorWith(answer);
      const store = await openDraftStore(nav, "k");
      expect(await store?.put("meta", "{}")).toBe(true);
      expect(await store?.put("object:a", "{}")).toBe(true);
      expect(asked.count).toBe(answer === "none" ? 0 : 1);
    }
  });

  it("shares its one ask with the editor's ask at a tour's open", async () => {
    // The editor asks at the first open already; the draft written after
    // it must not ask the browser a second time on the same page.
    const { nav, asked } = navigatorWith("granted");
    askToKeepStorage(nav.storage);
    askToKeepStorage(nav.storage);
    expect(asked.count).toBe(1);
    const store = await openDraftStore(nav, "editor:k");
    expect(await store?.put("meta", "{}")).toBe(true);
    expect(asked.count).toBe(1);
    // A call that throws at once reads as a refusal.
    expect(() =>
      askToKeepStorage({
        persist: () => {
          throw new Error("no");
        },
      }),
    ).not.toThrow();
    expect(() => askToKeepStorage(undefined)).not.toThrow();
  });
});
