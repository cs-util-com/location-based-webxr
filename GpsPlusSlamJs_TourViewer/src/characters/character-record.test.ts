import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { madeSkeleton } from "../test-support/made-skeleton.js";
import {
  CHARACTER_FORMAT,
  importedRecordOf,
  leftOutOf,
  nameProblem,
  newLibraryId,
  nextGuideName,
  recordOf,
  withDrawing,
} from "./character-record.js";

const GOOD = {
  format: 1,
  libraryId: "c1abc",
  name: "Ranger Rita",
  autoName: false,
  createdAtIso: "2026-11-10T08:00:00.000Z",
  steady: false,
  describedAs: "a fox",
  tool: "character maker",
};

describe("character-record", () => {
  // Why: the library lists only what reads as a record; a damaged
  // character.json must count as an interrupted save, never crash the list.
  it("reads a good record and refuses a broken one", () => {
    expect(recordOf(GOOD)).toEqual(GOOD);
    expect(recordOf({ ...GOOD, name: "" })).toBeNull();
    expect(recordOf({ ...GOOD, libraryId: 3 })).toBeNull();
    expect(recordOf({ ...GOOD, createdAtIso: "yesterday" })).toBeNull();
    expect(recordOf({ ...GOOD, format: 2 })).toBeNull();
    expect(recordOf(null)).toBeNull();
    expect(recordOf("x")).toBeNull();
  });

  // Why: unknown keys from a file must not ride along into the library.
  it("drops unknown keys", () => {
    expect(recordOf({ ...GOOD, extra: 1 })).toEqual(GOOD);
  });

  // Why: the format refuses an empty name and the field caps it at 40, so
  // rename says why with words instead of saving what a tour cannot hold.
  it("says what is wrong with a name", () => {
    expect(nameProblem("  ")).toBe("A name needs at least one letter.");
    expect(nameProblem("x".repeat(41))).toBe(
      "A name can have up to 40 letters.",
    );
    expect(nameProblem(" Pip ")).toBeNull();
  });

  // Why: a character saved without a name gets the first free "Guide N".
  it("finds the first unused Guide N name", () => {
    expect(nextGuideName([])).toBe("Guide 1");
    expect(nextGuideName(["Guide 1", "Guide 3"])).toBe("Guide 2");
  });

  // Why: library ids name folders; they must be safe file names and differ
  // for two saves in one millisecond.
  it("makes folder-safe ids", () => {
    const a = newLibraryId(1_700_000_000_000, () => 0.25);
    const b = newLibraryId(1_700_000_000_000, () => 0.5);
    expect(a).toMatch(/^c[0-9a-z]+$/);
    expect(a).not.toBe(b);
  });

  describe("a record read from a file", () => {
    // Why: an exchange file is untrusted; only the known fields of the right
    // type are taken, and a newer format is told apart so the import can
    // refuse it with words.
    it("takes the known fields and flags a newer format", () => {
      expect(
        importedRecordOf({
          format: 1,
          name: " Pip ",
          steady: true,
          describedAs: "d",
          x: 1,
        }),
      ).toEqual({ kind: "ok", name: "Pip", steady: true, describedAs: "d" });
      expect(
        importedRecordOf({ format: CHARACTER_FORMAT + 1, name: "Pip" }),
      ).toEqual({
        kind: "newer",
      });
      expect(importedRecordOf({ name: "Pip" })).toEqual({ kind: "unreadable" });
      expect(importedRecordOf({ format: 1, name: 7, steady: "yes" })).toEqual({
        kind: "ok",
        name: "",
        steady: false,
        describedAs: "",
      });
    });

    // Why: a lower row that is promised wrongly is a figure whose back is a
    // hole; without it the character is whole. A drawing is made larger by 1 /
    // size: of a tiny one nothing but a blur is left.
    it("tells of a lower row only where it reads", () => {
      const of = (bottomRow: unknown) => {
        const r = importedRecordOf({ format: 1, name: "Pip", bottomRow });
        return r.kind === "ok" ? r.bottomRow : r.kind;
      };
      expect(of([1, null, 0.5, 1])).toEqual([1, null, 0.5, 1]);
      expect(of([0.1, 1, 1, 1])).toEqual([0.1, 1, 1, 1]);
      for (const bad of [
        undefined,
        "all",
        [1, 1, 1],
        [1, 1, 1, "1"],
        [1, 1, 0, 1],
        [1, 1, 1e-9, 1],
        [1, 1, 0.09, 1],
        [1, 1, 1.5, 1],
        [1, 1, Number.NaN, 1],
        [null, null, null, null],
      ]) {
        expect(of(bad)).toBeUndefined();
      }
    });

    // Why: the skeleton of a file is anyone's text. Half of one stops the page
    // of the skeletons, and the character is whole without it.
    it("tells of a skeleton only where all of it reads", () => {
      const of = (skeleton: unknown) =>
        importedRecordOf({ format: 1, name: "Pip", skeleton });
      const plain = importedRecordOf({ format: 1, name: "Pip" });
      expect(plain).not.toHaveProperty("skeleton");
      const good = { version: 2, ...madeSkeleton() };
      expect(of(good)).toEqual({ ...plain, skeleton: madeSkeleton() });
      for (const bad of [
        ...[null, "all", 7, [], {}, JSON.stringify(good)],
        { ...good, version: 1 },
        { ...good, version: 3 },
        { ...good, points: { ...good.points, kneeL: undefined } },
        { ...good, points: { ...good.points, kneeL: [0, 99] } },
        { ...good, held: { R: {} } },
        madeSkeleton(),
      ]) {
        expect(of(bad)).toEqual(plain);
      }
    });

    // Why: a name longer than the field's cap is shortened, not refused.
    it("caps the name at 40", () => {
      const r = importedRecordOf({ format: 1, name: "y".repeat(60) });
      expect(r.kind === "ok" && r.name.length).toBe(40);
    });
  });
});

describe("a drawing that is left out", () => {
  const whole = recordOf({
    ...{ format: 1, libraryId: "c1", name: "Pip", autoName: false },
    ...{ createdAtIso: "2026-11-10T08:00:00.000Z", steady: true },
    ...{ describedAs: "", tool: "x" },
    bottomRow: [1, 0.9, 0.8, 0.7],
    actions: [1, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4, null],
  })!;

  // Why: the size is what puts it back as tall as the figure. Without it the
  // picture that is kept is of no use.
  it("keeps its size, and comes back as it was", () => {
    const out = withDrawing(whole, 5, true);
    expect(out.bottomRow).toEqual([1, null, 0.8, 0.7]);
    expect(leftOutOf(out)).toEqual([5]);
    expect(recordOf(JSON.parse(JSON.stringify(out)))).toEqual(out);
    expect(withDrawing(out, 5, false)).toEqual(whole);
  });

  // Why: a row of four `null` does not read, so readers would see a character
  // that has no such row, and one of the pages would write it like that.
  it("takes its row away when it was the last of it", () => {
    let one = whole;
    for (const i of [4, 5, 6, 7]) one = withDrawing(one, i, true);
    expect(one).not.toHaveProperty("bottomRow");
    expect(one.actions).toEqual(whole.actions);
    expect(withDrawing(one, 6, false).bottomRow).toEqual([
      ...[null, null, 0.8, null],
    ]);
    for (const i of [4, 5, 6, 7]) one = withDrawing(one, i, false);
    expect(one).toEqual(whole);
  });

  // Why: a second tap must not lose the size, and the upper row is what makes
  // it a character.
  it("is refused where there is none, and nothing happens twice", () => {
    const out = withDrawing(whole, 8, true);
    expect(withDrawing(out, 8, true)).toBe(out);
    expect(withDrawing(whole, 8, false)).toBe(whole);
    for (const i of [0, 3, 15, 16, 4.5]) {
      expect(() => withDrawing(whole, i, true)).toThrow("does not have");
    }
  });

  // Why: any order of leaving out and taking in has to end where it began.
  it("changes nothing else, in whatever order", () => {
    const steps = fc.array(
      fc.record({
        index: fc.integer({ min: 4, max: 14 }),
        isOut: fc.boolean(),
      }),
      { maxLength: 30 },
    );
    fc.assert(
      fc.property(steps, (all) => {
        const end = all.reduce(
          (rec, { index, isOut }) => withDrawing(rec, index, isOut),
          whole,
        );
        const last = new Map(all.map(({ index, isOut }) => [index, isOut]));
        const out = [...last].flatMap(([index, isOut]) => (isOut ? index : []));
        expect(leftOutOf(end)).toEqual(out.sort((a, b) => a - b));
        const back = out.reduce((rec, i) => withDrawing(rec, i, false), end);
        expect(back).toEqual(whole);
      }),
    );
  });

  // Why: a file does not have the picture of it.
  it("is not taken from a file", () => {
    const out = withDrawing(whole, 5, true);
    expect(importedRecordOf(out)).not.toHaveProperty("leftOut");
  });
});
