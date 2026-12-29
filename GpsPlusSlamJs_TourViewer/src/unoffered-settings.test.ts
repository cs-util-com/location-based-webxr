/**
 * What a write of the settings record keeps for another file of the tour.
 *
 * Why this suite matters: the record is written whole, over what the file that
 * is open now cannot show. Too little kept is lost work of a creator; too much
 * brings back what the creator changed since. `draft-saves.test.ts` walks both
 * pages through it; here are the borders of the rule.
 */
import type { TourManifest } from "gps-plus-slam-app-framework/ar/tour-manifest";
import { describe, expect, it } from "vitest";

import { openedTour, CAST, MOVED } from "./test-support/draft-pages.js";
import type { TourSettingsRecord } from "./tour-document-draft.js";
import { framesOf } from "./tour-document.js";
import { unofferedSettings, withUnoffered } from "./unoffered-settings.js";

const file: TourManifest = openedTour();
const frame = (id: string, title: string) => ({
  ...framesOf(file)[0]!,
  id,
  title,
});
const plain: TourSettingsRecord = { needsNoGps: false };

/** `next` written over the stored `record`, which is offered whole or not. */
const written = (
  record: TourSettingsRecord,
  next: TourSettingsRecord,
  offered = false,
) =>
  withUnoffered(
    next,
    unofferedSettings(
      JSON.stringify(record),
      record,
      offered ? record : undefined,
      file,
    ),
  );
const unseen = (record: TourSettingsRecord) =>
  unofferedSettings(JSON.stringify(record), record, undefined, file)?.unseen;

describe("a write of the settings over a file that cannot show all of them", () => {
  it("is as it was where there is no stored record", () => {
    expect(
      withUnoffered(
        plain,
        unofferedSettings(undefined, undefined, undefined, file),
      ),
    ).toBe(plain);
  });

  // Why: the creator's newest word on a part counts, or a change could never
  // be made over the older file.
  it("takes the page's own version of a part it names", () => {
    const record = {
      ...plain,
      frames: [frame("far", "old")],
      stations: [{ id: "far", geo: MOVED }],
    };
    const own = { id: "far", geo: { ...MOVED, lat: 1 } };
    const next = {
      ...plain,
      frames: [frame("far", "new")],
      stations: [own],
    };
    expect(written(record, next)).toEqual(next);
    const without = { ...plain, frames: [], deletedStations: ["far"] };
    expect(written({ ...plain, frames: record.frames }, without)).toEqual(
      without,
    );
  });

  // Why: the page shows the file's cover, so only another one is a choice.
  it("keeps a cover it has no picture for until another one is chosen", () => {
    const record = { ...plain, details: { cover: "far" } };
    const name = { ...plain, details: { title: "Our walk" } };
    expect(written(record, name).details).toEqual({
      title: "Our walk",
      cover: "far",
    });
    expect(written(record, plain).details).toEqual({ cover: "far" });
    const chosen = { ...plain, details: { cover: CAST.id } };
    expect(written(record, chosen).details).toEqual(chosen.details);
  });

  // Why: a Restore leaves out a character whose picture the file lacks, and the
  // page's own list then goes without it.
  it("keeps a character whose picture the file lacks", () => {
    const far = { id: "far", name: "Far", image: "far-picture" };
    const near = { id: "near", name: "Near", image: CAST.id };
    const record = { ...plain, characters: [far, near] };
    const next = { ...plain, characters: [] };
    expect(written(record, next, true).characters).toEqual([far]);
    expect(unseen(record)).toBe(true);
  });

  // Why: a record that counts as unseen is never marked as saved. Where the
  // file shows all of it, saved work would be offered for ever.
  it("counts only what the file cannot show", () => {
    const id = file.stations[0]!.id;
    const shown = {
      ...plain,
      details: { cover: CAST.id },
      stations: [{ id, geo: MOVED }],
      frames: [frame(id, "The gate")],
      deletedStations: [file.stations[1]!.id],
      order: file.stations.map((s) => s.id),
      characters: [{ id: "near", name: "Near", image: CAST.id }],
    };
    expect(unseen(shown)).toBe(false);
    for (const part of [
      { stations: [{ id: "far", geo: MOVED }] },
      { frames: [frame("far", "x")] },
      { createdStations: [frame("far", "x")] },
      { deletedStations: ["far"] },
      { order: ["far", id] },
      { details: { cover: "far" } },
    ]) {
      expect(unseen({ ...shown, ...part }), JSON.stringify(part)).toBe(true);
    }
  });
});
