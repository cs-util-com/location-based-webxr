import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { parseCsv } from "../src/rules/csv.ts";
import { serializeCsv, stripColumns } from "./rule-table-snapshot.mjs";

// Fields drawn from the characters that make CSV hard: commas, quotes, CR, LF.
const field = fc.string({
  unit: fc.constantFrom("a", "b", " ", ",", '"', "\n", "\r", "%"),
  maxLength: 6,
});

const table = fc
  .integer({ min: 1, max: 5 })
  .chain((width) =>
    fc.array(fc.array(field, { minLength: width, maxLength: width }), {
      minLength: 1,
      maxLength: 6,
    }),
  )
  // A row that is a single empty field serializes to an empty line, which no
  // CSV reader can tell from "no row"; the sheet never contains one.
  .filter((rows) => rows.every((row) => row.length > 1 || row[0] !== ""));

describe("rule-table snapshot CSV properties", () => {
  // Why this test matters: the strip is only safe if writing a table and
  // reading it back gives the same table for every awkward field.
  it("parseCsv inverts serializeCsv", () => {
    fc.assert(
      fc.property(table, (rows) => {
        expect(parseCsv(serializeCsv(rows))).toEqual(rows);
      }),
    );
  });

  // Why this test matters: stripping one column must leave every other cell
  // of every row exactly where the parser expects it.
  it("stripColumns removes exactly the named column", () => {
    fc.assert(
      fc.property(table, fc.nat(), (rows, pick) => {
        const width = rows[0].length;
        const drop = pick % width;
        const header = rows[0].map((_, i) => `c${i}`);
        const csv = serializeCsv([header, ...rows]);
        const expected = [header, ...rows].map((row) =>
          row.filter((_, i) => i !== drop),
        );
        const stripped = parseCsv(stripColumns(csv, [`c${drop}`]));
        // A one-column table stripped to zero columns has nothing to compare.
        if (width === 1) return;
        expect(stripped).toEqual(expected);
      }),
    );
  });
});
