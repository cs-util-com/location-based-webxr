/**
 * Any stored settings record, opened over any file, and any write there.
 *
 * Why this suite matters: the parts of a record are compared list by list, and
 * each list can name a station the others do not. A case nobody thought of
 * loses a creator's work or brings an old value back, so the rules are held for
 * all combinations instead of the listed ones.
 */
import fc from "fast-check";
import type { TourManifest } from "gps-plus-slam-app-framework/ar/tour-manifest";
import { describe, expect, it } from "vitest";

import { CAST, MOVED, openedTour } from "./test-support/draft-pages.js";
import type { TourSettingsRecord } from "./tour-document-draft.js";
import { framesOf } from "./tour-document.js";
import {
  coverChosen,
  openSettings,
  settingsText,
  withShown,
} from "./unoffered-settings.js";

const LISTS = [
  "frames",
  "createdStations",
  "stations",
  "deletedStations",
  "order",
  "characters",
] as const;
const file: TourManifest = { ...openedTour(), saves: ["s1"] };
const HERE = file.stations.map((s) => s.id);
const IDS = [...HERE, "far-1", "far-2"];
const plain = framesOf(file)[0]!;

const some = <T>(entry: (id: string) => fc.Arbitrary<T>, ids = IDS) =>
  fc.subarray(ids).chain((picked) => fc.tuple(...picked.map(entry)));
const frame = (id: string) =>
  fc
    .constantFrom("The gate", "The hill", undefined)
    .map((title) => ({ ...plain, id, ...(title && { title }) }));
const pose = (id: string) =>
  fc.integer({ min: 0, max: 9 }).map((n) => ({
    id,
    geo: { ...MOVED, lat: MOVED.lat + n / 10_000 },
  }));
const character = (id: string) =>
  fc
    .constantFrom(CAST.id, "far-picture")
    .map((image) => ({ id, name: id, image }));
const cover = fc.constantFrom(CAST.id, "far-picture", undefined);
const record = (
  ids = IDS,
  covers: fc.Arbitrary<string | undefined> = cover,
): fc.Arbitrary<TourSettingsRecord> =>
  fc
    .record(
      {
        needsNoGps: fc.constant(false),
        details: fc
          .tuple(fc.constantFrom("Our walk", "Old"), covers)
          .map(([title, c]) => ({ title, ...(c && { cover: c }) })),
        frames: some(frame, ids),
        createdStations: some(frame, ids),
        stations: some(pose, ids),
        deletedStations: fc.subarray(ids),
        order: fc.shuffledSubarray(ids),
        characters: some(character, ["c1", "c2"]),
      },
      { requiredKeys: ["needsNoGps"] },
    )
    .map((made) => JSON.parse(JSON.stringify(made)) as TourSettingsRecord);
const saves = fc.constantFrom(undefined, ["s1"], ["s2"]);
const stored = fc
  .tuple(record(), fc.option(record(), { nil: undefined }), saves, saves)
  .map(([own, waits, since, waitsSince]) => {
    const { needsNoGps: _n, details, ...lists } = waits ?? {};
    return JSON.stringify({
      ...own,
      since,
      ...(waits && {
        waits: { ...lists, cover: details?.cover, since: waitsSince },
      }),
    });
  });

type Stored = TourSettingsRecord & { waits?: Record<string, unknown> };
/** `next` written by a page that has `file` open, over `text`. */
function write(text: string | undefined, next: TourSettingsRecord): string {
  const opened = coverChosen(openSettings(text, file, true), next);
  return settingsText(withShown(next, opened), opened.waits, file)!;
}
const idOf = (entry: unknown): string =>
  typeof entry === "string" ? entry : (entry as { id: string }).id;

/** `DRAFT_SETTINGS_RUNS` raises the runs for a sweep. */
const RUNS = { numRuns: Number(process.env["DRAFT_SETTINGS_RUNS"] ?? 300) };

describe("the settings written over any stored record", () => {
  it("has every value the page names, each id once, and none of them waiting", () => {
    fc.assert(
      fc.property(stored, record(), (text, next) => {
        const { waits = {}, ...own } = JSON.parse(write(text, next)) as Stored;
        expect(own).toMatchObject(next);
        for (const list of LISTS) {
          const mine = (own[list] ?? []).map(idOf);
          const kept = ((waits[list] ?? []) as unknown[]).map(idOf);
          expect(new Set(mine).size, list).toBe(mine.length);
          expect(new Set(kept).size, list).toBe(kept.length);
          const named = (next[list] ?? []).map(idOf);
          expect(kept.filter((id) => named.includes(id))).toEqual([]);
        }
      }),
      RUNS,
    );
  }, 120_000);

  it("is the same written twice", () => {
    fc.assert(
      fc.property(stored, record(), (text, any) => {
        // A page names the stations of its file, and those a Restore brought.
        const { shown = {} as TourSettingsRecord } = openSettings(
          text,
          file,
          true,
        );
        const known = new Set([
          ...HERE,
          ...[shown.frames, shown.createdStations].flatMap((list) =>
            (list ?? []).map(idOf),
          ),
        ]);
        const next = {
          ...any,
          ...Object.fromEntries(
            LISTS.flatMap((list) => {
              if (list === "characters" || any[list] === undefined) return [];
              const entries: readonly unknown[] = any[list];
              return [[list, entries.filter((e) => known.has(idOf(e)))]];
            }),
          ),
        };
        const once = write(text, next);
        expect(JSON.parse(write(once, next))).toEqual(JSON.parse(once));
      }),
      RUNS,
    );
  }, 120_000);

  it("leaves nothing waiting of a record that the file shows whole", () => {
    const near = record(HERE, fc.constantFrom(CAST.id, undefined)).filter(
      (r) => r.characters?.every((c) => c.image === CAST.id) ?? true,
    );
    fc.assert(
      fc.property(near, near, (made, next) => {
        const text = JSON.stringify(made);
        expect(openSettings(text, file, true).waits).toBeUndefined();
        expect(JSON.parse(write(text, next))).not.toHaveProperty("waits");
      }),
      RUNS,
    );
  }, 120_000);
});
