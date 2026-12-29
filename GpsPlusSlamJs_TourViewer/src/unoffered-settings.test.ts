/**
 * What a write of the settings record keeps for another file of the tour.
 *
 * Why this suite matters: the record is written whole, over what the file that
 * is open now cannot show. Too little kept is lost work of a creator; too much
 * brings back what the creator changed since. `draft-waiting-settings.test.ts`
 * walks both pages through it; here are the borders of the rule.
 */
import type { TourManifest } from "gps-plus-slam-app-framework/ar/tour-manifest";
import { describe, expect, it } from "vitest";

import { openedTour, CAST, MOVED } from "./test-support/draft-pages.js";
import type { TourSettingsRecord } from "./tour-document-draft.js";
import { framesOf } from "./tour-document.js";
import {
  coverChosen,
  offerDeleted,
  openSettings,
  settingsText,
  withShown,
} from "./unoffered-settings.js";

const file: TourManifest = { ...openedTour(), saves: ["s1"] };
const [near, other] = file.stations.map((s) => s.id) as [string, string];
const frame = (id: string, title?: string) => {
  const { title: _own, ...plain } = framesOf(file)[0]!;
  return { ...plain, id, ...(title === undefined ? {} : { title }) };
};
const plain: TourSettingsRecord = { needsNoGps: false };
const open = (record: object, over = file) =>
  openSettings(JSON.stringify(record), over, false);

/** `next` written by a page that has `file` open, over the stored `record`. */
function written(record: object, next: TourSettingsRecord) {
  const opened = coverChosen(open(record), next);
  const text = settingsText(withShown(next, opened), opened.waits, file);
  return JSON.parse(text ?? "null") as Record<string, unknown>;
}

describe("a write of the settings over a file that cannot show all of them", () => {
  // Why: without a stored record there is nothing to keep, and the write says
  // over which save it was made.
  it("is the page's own where there is no stored record", () => {
    const opened = openSettings(undefined, file, false);
    expect(opened.shown).toBeUndefined();
    expect(JSON.parse(settingsText(plain, opened.waits, file) ?? "")).toEqual({
      ...plain,
      since: ["s1"],
    });
    expect(settingsText(null, undefined, file)).toBeUndefined();
  });

  // Why: the creator's newest word on a part counts, or a change could never
  // be made over the older file.
  it("takes the page's own version of a part it names", () => {
    const record = {
      ...plain,
      frames: [frame("far")],
      stations: [{ id: "far", geo: MOVED }],
    };
    expect(written(record, plain)["waits"]).toEqual({
      frames: record.frames,
      stations: record.stations,
    });
    const own = { id: "far", geo: { ...MOVED, lat: 1 } };
    const next = { ...plain, frames: [frame("far", "new")], stations: [own] };
    expect(written(record, next)).toEqual({ ...next, since: ["s1"] });
    const gone = { ...plain, frames: [], deletedStations: ["far"] };
    expect(written(record, gone)).toEqual({ ...gone, since: ["s1"] });
  });

  // Why: the page shows the file's cover, so only another one is a choice.
  it("keeps a cover it has no picture for until another one is chosen", () => {
    const record = { ...plain, details: { title: "Old", cover: "far" } };
    const name = { ...plain, details: { title: "Our walk" } };
    expect(written(record, name)).toMatchObject({
      details: name.details,
      waits: { cover: "far" },
    });
    expect(written(record, plain)).toMatchObject({
      details: { title: "Old" },
      waits: { cover: "far" },
    });
    const chosen = { ...plain, details: { cover: CAST.id } };
    expect(written(record, chosen)).toEqual({ ...chosen, since: ["s1"] });
  });

  // Why: a Restore leaves out a character whose picture the file lacks, and the
  // page's own list then goes without it.
  it("keeps a character whose picture the file lacks, unless its offer was deleted", () => {
    const far = { id: "far", name: "Far", image: "far-picture" };
    const shown = { id: "near", name: "Near", image: CAST.id };
    const record = { ...plain, characters: [far, shown] };
    expect(written(record, { ...plain, characters: [] })["waits"]).toEqual({
      characters: [far],
    });
    expect(offerDeleted(open(record), file).waits).toBeUndefined();
    // Alone, it is no word about the file's own characters.
    expect(open({ waits: { characters: [far] } }).shown).toBeUndefined();
  });

  // Why: what waits is no part of a save over this file. Where the file shows
  // all of the record, nothing may stay behind the save.
  it("counts only what the file cannot show", () => {
    const shown = {
      ...plain,
      details: { cover: CAST.id },
      stations: [{ id: near, geo: MOVED }],
      frames: [frame(near, "The gate")],
      deletedStations: [other],
      order: [other, near],
      characters: [{ id: "near", name: "Near", image: CAST.id }],
    };
    expect(open(shown)).toMatchObject({ shown, waits: undefined });
    for (const [part, waits] of [
      [{ stations: [{ id: "far", geo: MOVED }] }],
      [{ frames: [frame("far")] }],
      [{ createdStations: [frame("far")] }],
      [{ deletedStations: ["far"] }],
      [{ order: ["far", near] }],
      [{ details: { cover: "far" } }, { cover: "far" }],
    ] as const) {
      expect(open({ ...shown, ...part }).waits, JSON.stringify(part)).toEqual(
        waits ?? part,
      );
    }
  });

  // Why: only a file that came after the change can say that the station is
  // gone. An older one, or one of another branch, lacks it all the same.
  it("ends a station's changes only over a file that came after them", () => {
    const changes = {
      frames: [frame("far")],
      stations: [{ id: "far", geo: MOVED }],
      deletedStations: ["farther"],
      order: ["far", near, other],
    };
    for (const [since, ends] of [
      [["s1"], true],
      [["s1", "s2"], false],
      [["s2"], false],
      [undefined, false],
    ] as const) {
      const own = open({ ...plain, ...changes, since });
      const waiting = open({ waits: { ...changes, since } });
      for (const { shown, waits } of [own, waiting]) {
        expect(waits === undefined, String(since)).toBe(ends);
        expect(shown?.order ?? []).toEqual(ends ? [near, other] : []);
        expect(JSON.stringify(shown ?? "")).not.toContain("far");
      }
    }
  });

  // Why: the page's own order is offered where it moves the stations that are
  // there. One that only waited is no word about them: another device may have
  // moved them since.
  it("shows an order with a missing station only as the page's own", () => {
    const order = ["far", other, near];
    const own = open({ ...plain, frames: [], order });
    expect(own.shown?.order).toEqual(order);
    expect(own.waits?.order).toEqual(order);
    const waiting = open({ ...plain, waits: { order } });
    expect(waiting.shown?.order ?? []).toEqual([]);
    expect(waiting.waits?.order).toEqual(order);
  });

  // Why: a story may hold what the creator recorded: it is offered, not
  // dropped. So is a station that was made here, which no file had.
  it("ends no station with a story, and none that was made here", () => {
    const story = {
      kind: "story",
      id: "tale",
      title: "T",
      children: [],
    };
    const told = { ...frame("far"), children: [story] };
    const made = frame("made", "Mine");
    const record = {
      ...plain,
      frames: [told, made],
      createdStations: [made],
      since: ["s1"],
    };
    const { shown, waits } = open(record);
    const ids = [...(shown?.frames ?? []), ...((waits?.frames ?? []) as [])];
    expect(ids.map(({ id }) => id).sort()).toEqual(["far", "made"]);
  });

  // Why: the draft of a crashed or foreign writer must cost no more than itself.
  it.each(["", "null", "[]", "{}", '{"needsNoGps":true,"frames":7}'])(
    "reads %j without throwing",
    (text) => {
      expect(openSettings(text, file, false).waits).toBeUndefined();
    },
  );
});
