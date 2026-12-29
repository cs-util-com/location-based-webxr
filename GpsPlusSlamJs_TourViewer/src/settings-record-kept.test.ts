/**
 * Why this suite matters: the settings record is one file for all of a tour's
 * stations, details and characters, and each write replaces it whole. What a
 * page may not offer over the opened file is therefore lost with its next
 * write, unless these rules name it and carry it on.
 */
import {
  createEmptyTourManifest,
  type TourManifest,
  type TourStation,
} from "gps-plus-slam-app-framework/ar/tour-manifest";
import { describe, expect, it } from "vitest";

import {
  markedSaved,
  settingsApart,
  settingsText,
} from "./settings-record-kept.js";
import { pin } from "./test-support/draft-pages.js";
import { tourOf } from "./test-support/tour-of.js";
import type { TourSettingsRecord } from "./tour-document-draft.js";

const FILE: TourManifest = {
  ...tourOf([pin("a"), pin("b")]),
  title: "The walk",
};
const frameOf = (id: string, title?: string): TourStation => ({
  ...FILE.stations[0]!,
  id,
  children: [],
  ...(title === undefined ? {} : { title }),
});
const AWAY = frameOf("st-x", "The spring");
const placeOf = ({ id, geo }: TourStation) => ({ id, geo });

const apart = (
  record: TourSettingsRecord & { readonly saved?: true },
  images: readonly string[] = [],
  named: readonly string[] = [],
) => {
  const { saved: _saved, ...read } = record;
  return settingsApart(
    JSON.stringify(record),
    read,
    FILE,
    new Set(images),
    new Set(named),
  );
};
const stored = (text: string | undefined): unknown =>
  JSON.parse(text ?? "null");

describe("settingsApart", () => {
  // Why: offered, the station would come back without its items; dropped, its
  // new title is lost.
  it("keeps a station the file lacks out of the offer, and counts it", () => {
    const { offered, kept, stations } = apart({
      needsNoGps: false,
      frames: [frameOf("st-a", "The gate"), AWAY],
      stations: [placeOf(FILE.stations[1]!), placeOf(AWAY)],
    });
    expect(offered.frames?.map((f) => f.id)).toEqual(["st-a"]);
    expect(kept?.["frames"]).toEqual([AWAY]);
    expect(kept?.["stations"]).toContainEqual(placeOf(AWAY));
    expect(stations).toEqual(["st-x"]);
  });

  // Why: the list names every station. With one of the file moved the rest of it
  // is offered, and "Delete it" about that one took the other's place along.
  it("keeps the place of a station the file lacks beside one that is offered", () => {
    const [a, b] = FILE.stations.map(placeOf);
    const moved = { ...b!, geo: { ...b!.geo, lat: b!.geo.lat + 1 } };
    const { kept, offered } = apart({
      needsNoGps: false,
      stations: [a!, moved, placeOf(AWAY)],
    });
    expect(kept).toEqual({ needsNoGps: false, stations: [placeOf(AWAY)] });
    expect(offered.stations).toContainEqual(moved);
  });

  // Why: a station made here is missing in every file, and its items are
  // offered: it belongs to them, unless they are kept.
  it("leaves a station this page made in the offer, and keeps it for kept items", () => {
    const record = {
      needsNoGps: false,
      frames: [],
      createdStations: [AWAY],
    };
    expect(apart(record).kept).toBeNull();
    expect(apart(record).offered.createdStations).toEqual([AWAY]);
    expect(apart(record, [], ["st-x"]).kept?.["createdStations"]).toEqual([
      AWAY,
    ]);
  });

  // Why: a frame that does not read here names a picture of a newer file.
  it("keeps a frame that did not read", () => {
    const text = JSON.stringify({ needsNoGps: false, frames: [AWAY, null] });
    const read = { needsNoGps: false, frames: [] };
    const { kept } = settingsApart(text, read, FILE, new Set(), new Set());
    expect(kept?.["frames"]).toEqual([AWAY, null]);
  });

  // Why: the same record is a saved change over its own file, and an unsaved
  // change back over an older one.
  it("keeps what the file has already until a save wrote the record", () => {
    const record = {
      needsNoGps: false,
      details: { title: "The walk" },
      stations: FILE.stations.map(placeOf),
      frames: [frameOf("st-a")],
      deletedStations: ["st-gone"],
      characters: [],
    };
    const { kept } = apart(record);
    expect(kept).toEqual(record);
    expect(apart({ ...record, saved: true }).kept).toBeNull();
  });

  // Why: neither can be shown without its picture, and a later write would
  // state the tour's own in its place.
  it("keeps a cover and characters whose picture is not here", () => {
    const record = {
      needsNoGps: false,
      saved: true as const,
      details: { title: "The walk", cover: "later" },
      characters: [{ id: "k1", name: "Rita", image: "rita" }],
    };
    const { kept, offered } = apart(record);
    expect(kept).toEqual({
      details: record.details,
      characters: record.characters,
    });
    expect(offered.characters).toBeUndefined();
    expect(apart(record, ["later", "rita"]).kept).toBeNull();
  });
});

describe("settingsText", () => {
  // Why: this is the write that once lost the rest.
  it("stores the page's record beside what is kept, its own first", () => {
    const text = settingsText(
      {
        needsNoGps: true,
        frames: [frameOf("st-a", "The gate")],
        details: { title: "The tour" },
        characters: [],
      },
      {
        frames: [frameOf("st-a", "An older title"), AWAY],
        deletedStations: ["st-gone"],
        details: { title: "The walk", cover: "later" },
        characters: [{ id: "k1", name: "Rita", image: "rita" }],
        needsNoGps: false,
      },
      FILE,
      null,
    );
    expect(stored(text)).toEqual({
      needsNoGps: true,
      frames: [frameOf("st-a", "The gate"), AWAY],
      deletedStations: ["st-gone"],
      details: { title: "The tour", cover: "later" },
      characters: [{ id: "k1", name: "Rita", image: "rita" }],
    });
  });

  // Why: a cover chosen here is newer than the one that could not be shown.
  it("lets a cover chosen here win over the kept one", () => {
    const text = settingsText(
      { needsNoGps: false, details: { cover: "mine" } },
      { details: { cover: "later" } },
      FILE,
      null,
    );
    expect(stored(text)).toMatchObject({ details: { cover: "mine" } });
  });

  it("stores the kept part alone, and nothing for neither", () => {
    expect(stored(settingsText(null, { frames: [AWAY] }, FILE, null))).toEqual({
      frames: [AWAY],
    });
    expect(settingsText(null, null, FILE, null)).toBeUndefined();
  });

  // Why: the mark alone lets a later open drop the record.
  it("marks a record that the last save holds whole, and only that", () => {
    const mine = { needsNoGps: false, details: { title: "The walk" } };
    expect(stored(settingsText(mine, null, FILE, FILE))).toEqual({
      ...mine,
      saved: true,
    });
    const other = { ...mine, details: { title: "Another" } };
    expect(stored(settingsText(other, null, FILE, FILE))).toEqual(other);
    expect(stored(settingsText(mine, null, FILE, null))).toEqual(mine);
  });
});

describe("markedSaved", () => {
  it("marks a stored record once, when the written tour holds it", () => {
    const record = { needsNoGps: false, details: { title: "The walk" } };
    const text = JSON.stringify(record);
    const marked = markedSaved(text, record, FILE);
    expect(stored(marked)).toEqual({ ...record, saved: true });
    expect(markedSaved(marked ?? "", record, FILE)).toBeUndefined();
    expect(
      markedSaved(text, record, createEmptyTourManifest()),
    ).toBeUndefined();
  });
});
