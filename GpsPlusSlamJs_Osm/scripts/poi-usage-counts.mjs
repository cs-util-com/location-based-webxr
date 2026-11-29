/**
 * Projects the rule sheet's `Count` column (worldwide usage per tag, from
 * taginfo) into the test-only file
 * `scripts/__test-fixtures__/poi-usage-counts.csv`.
 *
 * The counts decide which POI kinds get their own 3D model: the fifty most
 * common eligible kinds. They are OSM-derived, so they stay out of the shipped
 * package; the importer writes them beside the scripts, and
 * `poi-usage-counts.test.mjs` checks the committed model registry against a
 * ranking of them. A re-import that moves a kind in or out of the fifty fails
 * that test until the models follow.
 *
 * @see poi-usage-counts.mjs.md
 */

import { parseCsv } from "../src/rules/csv.ts";
import { serializeCsv } from "./rule-table-snapshot.mjs";

/**
 * The leading integer of a `Count` cell, or `undefined` when it holds none.
 *
 * The sheet writes counts like `"6 109 792\n30.12%"`: a space-grouped number, a
 * newline, a percentage. `Number` gives `NaN` for that, and reading the second
 * line as digits would turn `30.12%` into 3012, so only the first line is read,
 * with all whitespace removed (the `\s` class covers the non-breaking and thin
 * spaces spreadsheet exports use).
 */
export function parseUsageCount(raw) {
  if (typeof raw !== "string") return undefined;
  const digits = (raw.split("\n")[0] ?? "").replace(/\s/g, "");
  return /^\d+$/.test(digits) ? Number(digits) : undefined;
}

/**
 * `Key,Value,Count` for every sheet row with an `id` and a readable count, the
 * count as a plain integer.
 *
 * Throws when a column is missing: a renamed sheet column would otherwise
 * write an empty file and the model check would fail for the wrong reason.
 */
export function toUsageCountsCsv(csv) {
  if (typeof csv !== "string") {
    throw new TypeError("toUsageCountsCsv expects CSV");
  }
  const [header = [], ...rows] = parseCsv(csv);
  const [id, key, value, count] = ["id", "Key", "Value", "Count"].map(
    (name) => {
      const index = header.indexOf(name);
      if (index < 0) {
        throw new Error(
          `Column ${JSON.stringify(name)} not in the sheet header`,
        );
      }
      return index;
    },
  );
  const out = [["Key", "Value", "Count"]];
  for (const row of rows) {
    const n = parseUsageCount(row[count]);
    if ((row[id] ?? "").trim() === "" || n === undefined) continue;
    out.push([(row[key] ?? "").trim(), (row[value] ?? "").trim(), String(n)]);
  }
  return serializeCsv(out);
}
