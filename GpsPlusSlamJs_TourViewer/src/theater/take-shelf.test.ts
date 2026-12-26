/**
 * Why these tests matter: a decoded voice takes megabytes, so only what can
 * be played may stay; and a take whose files cannot be read must say so and
 * not stop the page.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { bufferOf } from "../test-support/theater-audio";
import { startOf, trackOf } from "../test-support/theater-bed";
import type { TakeStatus } from "./page-slice";
import type { StoredTake } from "./take-files";
import { createTakeShelf, type ShelvedTake } from "./take-shelf";

const storedOf = (over: Partial<StoredTake> = {}): StoredTake => ({
  start: startOf(),
  isWhole: true,
  recordedS: 4,
  voiceChunks: 4,
  poseChunks: 4,
  voice: new Blob([new Uint8Array(8)]),
  track: trackOf(4),
  ...over,
});
const decode = vi.fn();
const read = vi.fn<(takeId: string) => Promise<StoredTake | null>>();
const add = vi.fn();
let said: [string, TakeStatus][];
const shelfOf = () =>
  createTakeShelf({
    read,
    decode,
    log: { add },
    onStatus: (takeId, status) => said.push([takeId, status]),
  });
const wanted = (...ids: string[]): ShelvedTake[] =>
  ids.map((takeId) => ({ takeId, libraryId: "builtin:king" }));

beforeEach(() => {
  vi.clearAllMocks();
  said = [];
  read.mockImplementation(() => Promise.resolve(storedOf()));
  decode.mockImplementation(() =>
    Promise.resolve(
      bufferOf({ rate: 100, samples: new Float32Array(390).fill(0.2) }),
    ),
  );
});

describe("the takes that can be played", () => {
  it("are read once and let go of when nobody wants them", async () => {
    const shelf = shelfOf();
    shelf.hold(wanted("a", "b"));
    expect(said).toEqual([
      ["a", "reading"],
      ["b", "reading"],
    ]);
    expect(shelf.get("a")).toBeNull();
    expect(await shelf.statusOf("a")).toBe("ready");
    shelf.hold(wanted("a"));
    expect(read).toHaveBeenCalledTimes(2);
    expect(shelf.get("a")?.buffer?.duration).toBe(3.9);
    expect(shelf.get("b")).toBeNull();
    shelf.hold(wanted("a", "b"));
    expect(read).toHaveBeenCalledTimes(3);
  });

  it("are not taken up when nobody wants them any more", async () => {
    // Why this test matters: a take that is read slowly would come back
    // after another scene was opened.
    let give = (_: StoredTake): void => undefined;
    read.mockImplementation(() => new Promise((resolve) => (give = resolve)));
    const shelf = shelfOf();
    shelf.hold(wanted("a"));
    const status = shelf.statusOf("a");
    shelf.hold([]);
    give(storedOf());
    await status;
    expect(shelf.get("a")).toBeNull();
    expect(said).toEqual([["a", "reading"]]);
  });

  it("leave how far voice and movement are apart in the log", async () => {
    const shelf = shelfOf();
    shelf.hold(wanted("a"));
    await shelf.statusOf("a");
    expect(add).toHaveBeenCalledExactlyOnceWith("voice decoded", {
      takeId: "a",
      voiceLengthS: 3.9,
      poseSpanS: 4,
      driftS: expect.closeTo(-0.1, 6),
    });
  });
});

describe("a take that cannot be played", () => {
  const statusWith = async (setUp: () => void): Promise<TakeStatus | null> => {
    setUp();
    const shelf = shelfOf();
    shelf.hold(wanted("a"));
    const status = await shelf.statusOf("a");
    expect(said.at(-1)).toEqual(["a", status]);
    return status;
  };

  it("says that its files are gone", async () => {
    expect(await statusWith(() => read.mockResolvedValue(null))).toBe(
      "missing",
    );
  });

  it("says that they cannot be read, and logs why", async () => {
    const broken = new DOMException("bad sector", "NotReadableError");
    expect(await statusWith(() => read.mockRejectedValue(broken))).toBe(
      "missing",
    );
    expect(add).toHaveBeenCalledExactlyOnceWith(
      "error",
      expect.objectContaining({ where: "read a", name: "NotReadableError" }),
    );
  });

  it("says that it has no voice", async () => {
    const silent = storedOf({ voiceChunks: 0 });
    expect(await statusWith(() => read.mockResolvedValue(silent))).toBe(
      "voiceless",
    );
    expect(decode).not.toHaveBeenCalled();
  });

  it("is still seen when only its voice cannot be decoded", async () => {
    const shelf = shelfOf();
    decode.mockRejectedValue(new DOMException("no", "EncodingError"));
    shelf.hold(wanted("a"));
    expect(await shelf.statusOf("a")).toBe("mute");
    expect(shelf.get("a")?.placedAt(1)).not.toBeNull();
  });

  it("has no status when nobody asked for it", async () => {
    expect(await shelfOf().statusOf("x")).toBeNull();
  });
});
