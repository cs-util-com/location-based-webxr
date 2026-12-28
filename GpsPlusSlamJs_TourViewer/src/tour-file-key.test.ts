import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { TOUR_ID_PATTERN } from "gps-plus-slam-app-framework/ar/tour-archive";
import { isMacOsMetadataName } from "gps-plus-slam-app-framework/storage/zip-reader";

import {
  isTourContentKey,
  isTourFileKey,
  newTourId,
  tourFileKey,
  tourIdFileKey,
  tourSeriesFileKey,
  type TourFileKeyEntry,
} from "./tour-file-key.js";

/**
 * Why these tests matter (tour kit plan K0): a tour opened from a file has
 * no link, and its draft, its open-tour identity and its scan comparisons
 * hang on this key instead. A creator who downloads the same tour again
 * (new modification time, "tour (1).zip") must find their draft; a
 * different tour must never pick up someone else's.
 */

const ENTRIES: TourFileKeyEntry[] = [
  { filename: "tour.json", uncompressedSize: 40, crc32: 1234 },
  { filename: "content/p1.jpg", uncompressedSize: 9000, crc32: 99 },
  { filename: "content/", directory: true, uncompressedSize: 0 },
];

describe("tourFileKey", () => {
  it("is a prefixed 128-bit hex key, recognisable as a file key", async () => {
    const key = await tourFileKey(ENTRIES);
    expect(key).toMatch(/^local-file:[0-9a-f]{32}$/);
    expect(isTourFileKey(key)).toBe(true);
    expect(isTourFileKey("https://host.example/local-file:x.zip")).toBe(false);
  });

  it("is the same for the same content in another order, without folder entries", async () => {
    const reordered = [ENTRIES[1]!, ENTRIES[0]!];
    expect(await tourFileKey(reordered)).toBe(await tourFileKey(ENTRIES));
  });

  it("changes when any file's content, size or name changes", async () => {
    const base = await tourFileKey(ENTRIES);
    const edits: TourFileKeyEntry[][] = [
      [{ ...ENTRIES[0]!, crc32: 1235 }, ENTRIES[1]!],
      [{ ...ENTRIES[0]!, uncompressedSize: 41 }, ENTRIES[1]!],
      [{ ...ENTRIES[0]!, filename: "tour2.json" }, ENTRIES[1]!],
      [ENTRIES[0]!],
    ];
    for (const edit of edits) {
      expect(await tourFileKey(edit)).not.toBe(base);
    }
  });

  // Why: a size change is a content change, so it must change the key.
  // The names are the ones the key reads at all: a macOS metadata name
  // (`._x`, `__MACOSX/...`) is left out of the key by design, so a list
  // holding only such a file has no size in its key to tell apart.
  it("tells apart any two files that differ only in size (property)", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc
          .string({ minLength: 1, maxLength: 12 })
          .filter((name) => !isMacOsMetadataName(name)),
        fc.nat(),
        fc.nat(),
        async (name, size, crc) => {
          const a = await tourFileKey([
            { filename: name, uncompressedSize: size, crc32: crc },
          ]);
          const b = await tourFileKey([
            { filename: name, uncompressedSize: size + 1, crc32: crc },
          ]);
          expect(a).not.toBe(b);
        },
      ),
      { numRuns: 50 },
    );
  });

  // Why: this list once came out of the size property's generator. It is
  // not a collision: `._` is a macOS resource-fork name, which the key
  // leaves out (a Finder re-zip must keep the key), so both lists hash as
  // the empty list and no size reaches the key. Next to a real file the
  // metadata still adds nothing, and the real file's size still counts.
  it("leaves a lone macOS metadata file out, so its size does not change the key", async () => {
    const empty = await tourFileKey([]);
    const a = await tourFileKey([
      { filename: "._", uncompressedSize: 0, crc32: 0 },
    ]);
    const b = await tourFileKey([
      { filename: "._", uncompressedSize: 1, crc32: 0 },
    ]);
    expect(a).toBe(empty);
    expect(b).toBe(empty);
    const real = { filename: "session.json", uncompressedSize: 5, crc32: 1 };
    const meta = { filename: "._", uncompressedSize: 1, crc32: 0 };
    const withMeta = await tourFileKey([real, meta]);
    expect(withMeta).toBe(await tourFileKey([real]));
    expect(withMeta).not.toBe(empty);
    expect(
      await tourFileKey([{ ...real, uncompressedSize: 6 }, meta]),
    ).not.toBe(withMeta);
  });
});

/**
 * Why these tests matter (K0 milestone review R7): the key is the draft's
 * namespace. Keyed on every entry, a Finish (a new `tour.json`, a new
 * `qr/<id>.json`, new photos) gave the tour a NEW key, so the creator's
 * draft - work placed after the Finish, and its storage - was orphaned on
 * every Finish and on any re-zip that wrapped the files in a folder.
 */
describe("tourFileKey - stable across a Finish and a re-zip", () => {
  const RECORDING: TourFileKeyEntry[] = [
    { filename: "session.json", uncompressedSize: 300, crc32: 11 },
    { filename: "actions/000001.json", uncompressedSize: 900, crc32: 12 },
    {
      filename: "images/frame-000001.jpg",
      uncompressedSize: 50_000,
      crc32: 13,
    },
  ];

  it("keeps its key when a Finish rewrites tour.json and adds a level and photos", async () => {
    const before = await tourFileKey([
      ...RECORDING,
      { filename: "tour.json", uncompressedSize: 40, crc32: 1 },
    ]);
    const after = await tourFileKey([
      ...RECORDING,
      { filename: "tour.json", uncompressedSize: 900, crc32: 2 },
      { filename: "qr/abc123def456.json", uncompressedSize: 500, crc32: 3 },
      { filename: "content/p1.jpg", uncompressedSize: 70_000, crc32: 4 },
    ]);
    expect(after).toBe(before);
  });

  it("keeps its key when the same files are re-zipped inside a folder", async () => {
    const flat = await tourFileKey(RECORDING);
    const wrapped = await tourFileKey(
      RECORDING.map((e) => ({ ...e, filename: `mytour/${e.filename}` })),
    );
    expect(wrapped).toBe(flat);
  });

  // Why: corrected photo positions may be added to a recording's zip after
  // it was opened once. That changes no photo and no action, so a draft and
  // a kept splat made from the zip before must still be found.
  it.each(["", "mytour/"])(
    "keeps its key when corrected photo positions are added (under '%s')",
    async (folder) => {
      const wrapped = RECORDING.map((e) => ({
        ...e,
        filename: `${folder}${e.filename}`,
      }));
      const added = {
        filename: `${folder}photo-positions/1.json`,
        uncompressedSize: 40_000,
        crc32: 77,
      };
      expect(await tourFileKey([...wrapped, added])).toBe(
        await tourFileKey(RECORDING),
      );
    },
  );

  // Why: only that folder is left out. A file of another name is content.
  it("still counts a file whose folder only looks like it", async () => {
    const other = {
      filename: "my-photo-positions/1.json",
      uncompressedSize: 40_000,
      crc32: 77,
    };
    expect(await tourFileKey([...RECORDING, other])).not.toBe(
      await tourFileKey(RECORDING),
    );
  });

  it("still tells two different recordings apart", async () => {
    const other = RECORDING.map((e, i) => (i === 1 ? { ...e, crc32: 99 } : e));
    expect(await tourFileKey(other)).not.toBe(await tourFileKey(RECORDING));
  });

  it("falls back to every entry for a tour that is ONLY the tour kit's files", async () => {
    // A hand-built tour: nothing else names it, so a Finish does change
    // its key (until K1's seriesId gives every tour an identity).
    const a = await tourFileKey([
      { filename: "tour.json", uncompressedSize: 40, crc32: 1 },
    ]);
    const b = await tourFileKey([
      { filename: "tour.json", uncompressedSize: 41, crc32: 1 },
    ]);
    expect(a).not.toBe(b);
  });
});

describe("the series key (tour kit plan K1, the K0 review's R7 follow-up)", () => {
  // Why this matters: a file-opened tour's draft hangs on this key. A tour
  // that carries manifest.json has an identity of its own - its series id,
  // the same for every version - so its key is that id: a Finish, a new
  // version or a re-zip keeps the creator's draft attached. Without a
  // manifest the content key stays the fallback.
  it("is a file key carrying the series id", () => {
    const key = tourSeriesFileKey("K7fQ2mX9pL4sT8vB1nR6wA");
    expect(key).toBe("local-file:series:K7fQ2mX9pL4sT8vB1nR6wA");
    expect(isTourFileKey(key)).toBe(true);
  });

  it("the content key leaves out manifest.json and its signature, which a Finish drops", async () => {
    // A tour built on a recording (`session.json` is not a tour-kit file);
    // a tour of only tour-kit files falls back to every entry by design.
    const recorded: TourFileKeyEntry[] = [
      ...ENTRIES,
      { filename: "session.json", uncompressedSize: 90, crc32: 5 },
    ];
    const withList: TourFileKeyEntry[] = [
      ...recorded,
      { filename: "manifest.json", uncompressedSize: 300, crc32: 7 },
      { filename: "manifest.sig.json", uncompressedSize: 150, crc32: 8 },
    ];
    expect(await tourFileKey(withList)).toBe(await tourFileKey(recorded));
  });
});

describe("the tour id key (debug-captures plan, Q-I)", () => {
  // Why this matters: a tour of the tour kit's files alone is keyed by
  // every entry, so each save gave it a new key and left the draft behind.
  // A tour that carries its own id in tour.json is keyed by that id: every
  // save writes the same one, so a file saved from this tour opens under
  // the key its draft is kept by.
  it("is a file key carrying the id, apart from content and series keys", async () => {
    const key = tourIdFileKey("a1B2c3D4e5F6");
    expect(key).toBe("local-file:tour:a1B2c3D4e5F6");
    expect(isTourFileKey(key)).toBe(true);
    expect(key).not.toBe(tourSeriesFileKey("a1B2c3D4e5F6"));
    expect(await tourFileKey(ENTRIES)).not.toBe(key);
  });

  it("mints ids the manifest accepts, a different one each time (property)", () => {
    fc.assert(
      fc.property(fc.integer({ min: 2, max: 40 }), (n) => {
        const ids = Array.from({ length: n }, () => newTourId());
        expect(new Set(ids).size).toBe(n);
        for (const id of ids) {
          expect(id).toMatch(TOUR_ID_PATTERN);
          expect(id).toMatch(/^[0-9a-f]{32}$/);
        }
      }),
      { numRuns: 20 },
    );
  });

  // Why (B2a review finding 4): only the bare content key names a
  // recording rather than a tour; a refusal deletes drafts by every other
  // key, and by this one never.
  it("tells the bare content key from a series or tour id key", async () => {
    const content = await tourFileKey(ENTRIES);
    expect(isTourContentKey(content)).toBe(true);
    expect(isTourContentKey(tourIdFileKey("a1B2"))).toBe(false);
    expect(isTourContentKey(tourSeriesFileKey("a1B2"))).toBe(false);
    expect(isTourContentKey("https://example.test/tour.zip")).toBe(false);
  });
});

describe("tourFileKey and a macOS re-zip", () => {
  it("keeps the key of a recording that macOS Finder re-zipped from its folder", async () => {
    // Why: compressing a folder in the Finder wraps every entry in the
    // folder AND adds a __MACOSX/ tree of `._` resource-fork files. Those
    // made the folder no longer shared, so the wrapped names and the
    // metadata were hashed and the same recording got a new key: its
    // training and its draft were no longer found.
    const flat: TourFileKeyEntry[] = [
      { filename: "session.json", uncompressedSize: 30, crc32: 7 },
      { filename: "actions/000001.json", uncompressedSize: 200, crc32: 8 },
      { filename: "images/frame-000001.jpg", uncompressedSize: 9000, crc32: 9 },
    ];
    const finder: TourFileKeyEntry[] = [
      ...flat.map((e) => ({ ...e, filename: `walk/${e.filename}` })),
      { filename: "__MACOSX/", directory: true, uncompressedSize: 0 },
      {
        filename: "__MACOSX/walk/._session.json",
        uncompressedSize: 120,
        crc32: 1,
      },
      {
        filename: "__MACOSX/walk/actions/._000001.json",
        uncompressedSize: 120,
        crc32: 2,
      },
      { filename: "walk/._notes", uncompressedSize: 120, crc32: 3 },
    ];
    expect(await tourFileKey(finder)).toBe(await tourFileKey(flat));
  });
});
