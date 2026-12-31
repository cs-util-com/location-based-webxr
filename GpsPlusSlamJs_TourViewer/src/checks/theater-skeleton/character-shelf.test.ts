// @vitest-environment jsdom
/**
 * Why these tests matter: a file that is removed cannot be read back. Whatever
 * a person deletes must be whole as long as Undo is there, and go with all
 * that belongs to it afterwards.
 */
import { configureStore } from "@reduxjs/toolkit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createCharacterLibrary } from "../../characters/character-library";
import { memoryLibraryStore } from "../../characters/test-support/memory-library-store";
import { madeSkeleton } from "../../test-support/made-skeleton";
import { memoryStorage } from "../../test-support/memory-storage";
import { keptSkeleton, savedFigure } from "../../theater/kept-skeleton";
import { createCharacterShelf } from "./character-shelf";
import {
  charactersActions,
  charactersReducer,
  shownCharacters,
} from "./characters-slice";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const png = new Blob(["x"], { type: "image/png" });
function page({
  files = memoryLibraryStore(),
  skeletons = memoryStorage(),
} = {}) {
  let now = 0;
  const library = createCharacterLibrary(
    files,
    { now: () => (now += 1000), random: () => (now % 7) / 7 },
    skeletons,
  );
  const store = configureStore({ reducer: charactersReducer });
  const offers = document.createElement("div");
  const said: string[] = [];
  const open = vi.fn(() => Promise.resolve(library));
  const shelf = createCharacterShelf({
    ...{ library: open, dispatch: store.dispatch, offers },
    say: (words) => void said.push(words),
  });
  const save = async (name: string) => {
    const rec = await library.save({
      ...{ name, steady: true, describedAs: "", frames: png, image: png },
      skeleton: madeSkeleton(),
    });
    await shelf.refresh();
    return rec;
  };
  return {
    ...{ files, skeletons, library, store, offers, said, open, shelf, save },
    names: () => shownCharacters(store.getState())?.map(({ name }) => name),
    undo: () => offers.querySelector("button")!.click(),
    skeletonOf: (id: string) => keptSkeleton(savedFigure(id), skeletons),
  };
}
const undoIsGone = () => vi.advanceTimersByTimeAsync(6000);

describe("a character that is deleted", () => {
  it("is out of sight at once and off the device when Undo is gone", async () => {
    const { save, shelf, names, files, skeletonOf } = page();
    const [rita, pip] = [await save("Rita"), await save("Pip")];
    shelf.remove(rita, () => {});
    expect(names()).toEqual(["Pip"]);
    expect(
      [...files.files.keys()].some((k) => k.includes(rita.libraryId)),
    ).toBe(true);
    // The page comes to the front again meanwhile.
    await shelf.refresh();
    expect(names()).toEqual(["Pip"]);
    await undoIsGone();
    expect(names()).toEqual(["Pip"]);
    expect(
      [...files.files.keys()].some((k) => k.includes(rita.libraryId)),
    ).toBe(false);
    expect(skeletonOf(rita.libraryId)).toBeNull();
    expect(skeletonOf(pip.libraryId)).not.toBeNull();
  });

  // Why: the editor around the page lists what is on the device as soon as the
  // page is gone, and would offer one that was deleted a moment ago.
  it("goes at once when the page is left", async () => {
    const { save, shelf, files, offers } = page();
    const [rita, pip] = [await save("Rita"), await save("Pip")];
    shelf.remove(pip, () => {});
    await shelf.settled();
    expect(await files.ids()).toEqual([rita.libraryId]);
    expect(offers.childElementCount).toBe(0);
  });

  it("comes back whole with Undo, and stays", async () => {
    const { save, shelf, names, undo, library, files, skeletonOf } = page();
    const rita = await save("Rita");
    const before = [...files.files.keys()];
    const back = vi.fn();
    shelf.remove(rita, back);
    undo();
    expect(back).toHaveBeenCalledOnce();
    expect(names()).toEqual(["Rita"]);
    await undoIsGone();
    expect([...files.files.keys()]).toEqual(before);
    expect((await library.files(rita.libraryId)).record).toEqual(rita);
    expect(skeletonOf(rita.libraryId)).toEqual(madeSkeleton());
  });

  // Why: nothing is lost by a page that closes. It has not been removed yet,
  // so it is there the next time, with its skeleton, and can be deleted again.
  it("is there again when the page closes before Undo is gone", async () => {
    const { save, shelf, files, skeletons } = page();
    const rita = await save("Rita");
    shelf.remove(rita, () => {});
    vi.clearAllTimers();
    const next = page({ files, skeletons });
    await next.shelf.refresh();
    expect(next.names()).toEqual(["Rita"]);
    expect(next.skeletonOf(rita.libraryId)).toEqual(madeSkeleton());
  });

  it("goes when the next one is deleted, which has an Undo of its own", async () => {
    const { save, shelf, names, undo, library } = page();
    const [rita, pip] = [await save("Rita"), await save("Pip")];
    shelf.remove(rita, () => {});
    shelf.remove(pip, () => {});
    expect(names()).toEqual([]);
    await vi.advanceTimersByTimeAsync(0);
    undo();
    await undoIsGone();
    expect(names()).toEqual(["Pip"]);
    expect((await library.list()).entries).toHaveLength(1);
  });

  it("is back in the list, with the reason, when it cannot be removed", async () => {
    const { save, shelf, names, files, said } = page();
    const rita = await save("Rita");
    vi.spyOn(files, "remove").mockRejectedValue(new Error("it is in use"));
    shelf.remove(rita, () => {});
    await undoIsGone();
    expect(names()).toEqual(["Rita"]);
    expect(said).toEqual(["Rita could not be deleted: it is in use"]);
  });
});

// Why: a delete makes room only when Undo is gone. A save that does not wait
// for that fails on a full device, and one that waits for ever is as bad.
describe("the room of a deleted character", () => {
  /** Whether its folder was still there when the waiting was over. */
  async function waiting() {
    const all = page();
    const rita = await all.save("Rita");
    all.shelf.remove(rita, () => {});
    const over = vi.fn<(isThere: boolean) => void>();
    void all.shelf.room().then(() => {
      over([...all.files.files.keys()].some((k) => k.includes(rita.libraryId)));
    });
    await vi.advanceTimersByTimeAsync(5900);
    expect(over).not.toHaveBeenCalled();
    return { ...all, over };
  }

  it("is there once its folder is gone", async () => {
    const { over } = await waiting();
    await undoIsGone();
    expect(over).toHaveBeenCalledExactlyOnceWith(false);
  });

  // Why: a removal takes time. A save that begins with it still finds no room.
  it("is waited for until the removal is over, not only begun", async () => {
    const { over, files } = await waiting();
    const remove = files.remove.bind(files);
    let go!: () => void;
    const held = new Promise<void>((done) => (go = done));
    vi.spyOn(files, "remove").mockImplementation(async (id) => {
      await held;
      return remove(id);
    });
    await undoIsGone();
    expect(over).not.toHaveBeenCalled();
    go();
    await vi.advanceTimersByTimeAsync(0);
    expect(over).toHaveBeenCalledExactlyOnceWith(false);
  });

  it("is not waited for any longer after Undo", async () => {
    const { over, undo } = await waiting();
    undo();
    await vi.advanceTimersByTimeAsync(0);
    expect(over).toHaveBeenCalledExactlyOnceWith(true);
  });

  it("is not waited for when the folder cannot be removed", async () => {
    const { over, files } = await waiting();
    vi.spyOn(files, "remove").mockRejectedValue(new Error("it is in use"));
    await undoIsGone();
    expect(over).toHaveBeenCalledExactlyOnceWith(true);
  });

  it("needs no waiting when nothing was deleted", async () => {
    await expect(page().shelf.room()).resolves.toBeUndefined();
  });
});

describe("the list", () => {
  it("has the new name at once, and refuses none", async () => {
    const { save, shelf, names } = page();
    const { libraryId } = await save("");
    expect(names()).toEqual(["Guide 1"]);
    await shelf.rename(libraryId, " Rita ");
    expect(names()).toEqual(["Rita"]);
    await expect(shelf.rename(libraryId, " ")).rejects.toThrow();
    expect(names()).toEqual(["Rita"]);
  });

  // Why: an older answer that comes late would show what is no longer there.
  it("is that of the last question, whichever answer comes last", async () => {
    const { save, shelf, names, open, library } = page();
    await save("Rita");
    const old = await library.list();
    let answer!: () => void;
    open.mockResolvedValueOnce({
      ...library,
      list: () => new Promise((done) => (answer = () => done(old))),
    });
    const first = shelf.refresh();
    await save("Pip");
    answer();
    await first;
    expect(names()).toEqual(["Pip", "Rita"]);
  });

  it("says why it cannot be read, and keeps what it had", async () => {
    const { save, shelf, names, open, store } = page();
    await save("Rita");
    open.mockRejectedValueOnce(new Error("no storage"));
    await shelf.refresh();
    expect(store.getState().trouble).toBe("no storage");
    expect(names()).toEqual(["Rita"]);
    await shelf.refresh();
    expect(store.getState().trouble).toBe("");
    store.dispatch(charactersActions.described("a fox"));
    expect(store.getState().description).toBe("a fox");
  });
});
