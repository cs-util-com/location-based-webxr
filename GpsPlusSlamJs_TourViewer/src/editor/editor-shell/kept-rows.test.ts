/**
 * Why these tests matter: a model's notes and sections have no identity in
 * the format, only a place in a list. A text kept for one of them, that is
 * not in the tour, must follow its row or be given up: shown in another
 * row it is one keypress from being written there. These pin which row of
 * a changed list is still the same one, and when none is.
 */
import type {
  TourModelNote,
  TourModelSection,
} from "gps-plus-slam-app-framework/ar/tour-blocks";
import type { TourStation } from "gps-plus-slam-app-framework/ar/tour-manifest";
import { describe, expect, it } from "vitest";

// Activates the licence the station frame's geodesy needs.
import "../../test-support/tour-of.js";
import { stationContent } from "../../test-support/station-content.js";
import { fieldOfRow, followRow, keptRowOf, rowGoneWords } from "./kept-rows.js";

const note = (
  x: number,
  title = `Note ${String(x)}`,
  text?: string,
): TourModelNote => ({
  position: [x, 0, 0],
  normal: [0, 1, 0],
  title,
  ...(text === undefined ? {} : { text }),
});
const section = (
  x: number,
  name = `Section ${String(x)}`,
): TourModelSection => ({
  position: [x, 0, 0],
  normal: [1, 0, 0],
  name,
});

/** A tour whose model "m" has these notes and sections. */
const tourOf = (
  annotations: TourModelNote[],
  sections: TourModelSection[] = [],
) =>
  [
    {
      id: "a",
      title: "Gate",
      geo: { lat: 48.1371, lon: 11.5751, alt: 520, headingDeg: 30 },
      activateRadiusM: 50,
      foundRadiusM: 25,
      hint: "arrow",
      ...stationContent([
        {
          id: "m",
          kind: "model",
          view: "placed",
          asset: "horse",
          sizeM: 1,
          annotations,
          sections,
          pose: { position: [0, 0, 0], rotation: [0, 0, 0, 1] },
        },
      ]),
    },
  ] as unknown as TourStation[];

/** Where the text kept for row `index` of `before` belongs in `after`. */
function followed(
  before: TourModelNote[],
  index: number,
  after: TourModelNote[],
): number | null {
  const row = keptRowOf(tourOf(before), "m", `note-text:${String(index)}`);
  if (row === null) throw new Error("no row");
  const now = followRow(tourOf(after), row);
  if (now === "elsewhere") throw new Error("no model");
  return now === null ? null : now.index;
}

describe("keptRowOf", () => {
  it("names the row of a field, and none for a field that is no row", () => {
    // Why this test matters: only a field that names its row by its number
    // is followed; every other field is its item's own.
    const tour = tourOf([note(1), note(2)], [section(1)]);
    const row = keptRowOf(tour, "m", "note-title:1");
    expect(row).toMatchObject({ selected: "m", index: 1 });
    expect(row === null ? "" : fieldOfRow(row)).toBe("note-title:1");
    expect(row === null ? "" : rowGoneWords(row)).toBe(
      "The title typed for note 2 was not kept: that note was deleted or changed.",
    );
    const cut = keptRowOf(tour, "m", "section-name:0");
    expect(cut === null ? "" : rowGoneWords(cut)).toBe(
      "The name typed for section 1 was not kept: that section was deleted or changed.",
    );
    for (const [selected, field] of [
      ["m", "title"],
      ["m", "note-title:2"],
      ["m", "block:x:1"],
      ["gone", "note-title:0"],
      ["station:a", "title"],
    ] as const) {
      expect(keptRowOf(tour, selected, field), field).toBeNull();
    }
  });
});

describe("followRow", () => {
  const three = [note(1), note(2), note(3)];

  it.each([
    ["nothing changed", three, 1],
    ["a row above deleted", [note(2), note(3)], 0],
    ["a row below deleted", [note(1), note(2)], 1],
    ["a row added", [...three, note(4)], 1],
    ["its own words changed", [note(1), note(2, "Bell"), note(3)], 1],
    ["its own place changed", [note(1), note(9, "Note 2"), note(3)], 1],
    [
      "every row's words changed",
      [note(1, "A"), note(2, "B"), note(3, "C")],
      1,
    ],
    ["itself deleted", [note(1), note(3)], null],
    ["itself deleted and one added", [note(1), note(3), note(4)], null],
    ["one above deleted and one added", [note(2), note(3), note(4)], 0],
    ["all deleted", [], null],
  ] as const)("%s", (_what, after, want) => {
    // Why this test matters: each is one press in the inspector, or its
    // undo. A wrong row here is another note's text overwritten.
    expect(followed([...three], 1, [...after])).toBe(want);
  });

  it("gives a text up when two rows are the same and their number changed", () => {
    // Why this test matters: nothing tells which of two equal notes is
    // left. A guess would be right half of the time.
    const twin = note(1, "Door");
    expect(followed([twin, twin], 1, [twin])).toBeNull();
    expect(followed([twin, twin], 1, [twin, twin])).toBe(1);
  });

  it("follows a section in its own list", () => {
    // Why this test matters: the notes' list and the sections' change
    // apart; a deleted note moves no section.
    const row = keptRowOf(
      tourOf([note(1)], [section(1), section(2)]),
      "m",
      "section-name:1",
    );
    if (row === null) throw new Error("no row");
    expect(followRow(tourOf([], [section(1), section(2)]), row)).toMatchObject({
      index: 1,
    });
    expect(followRow(tourOf([note(1)], [section(2)]), row)).toMatchObject({
      index: 0,
    });
  });

  it("answers apart for a tour without the model", () => {
    // Why this test matters: a deleted model comes back with an undo, its
    // notes as they were. Its texts are not given up before.
    const row = keptRowOf(tourOf(three), "m", "note-text:1");
    if (row === null) throw new Error("no row");
    expect(followRow([], row)).toBe("elsewhere");
  });
});
