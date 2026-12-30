import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { rowsOf } from "./character-rows.js";

// Why this test matters: a file shows all rows in one picture, and a cut that
// is off by one line would give each a strip of the other's figures.
describe("rowsOf", () => {
  it("cuts any tall picture into rows that make it up again", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 9 }),
        fc.integer({ min: 1, max: 9 }),
        fc.integer({ min: 1, max: 3 }),
        (width, height, count) => {
          const data = Uint8ClampedArray.from(
            { length: width * height * count * 4 },
            (_, i) => i,
          );
          const rows = rowsOf({ width, height: count * height, data }, count);
          expect(rows).toHaveLength(count);
          for (const row of rows) {
            expect([row.width, row.height]).toEqual([width, height]);
            expect(row.data).toHaveLength(width * height * 4);
          }
          expect(rows.flatMap((row) => [...row.data])).toEqual([...data]);
        },
      ),
    );
  });
});
