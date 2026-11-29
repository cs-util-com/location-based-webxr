import { describe, expect, it } from "vitest";

import { parseCsv } from "../src/rules/csv.ts";
import { DEFAULT_RULE_TABLE_CSV } from "../src/rules/default-rules.ts";
import {
  renderSnapshotModule,
  SHIPPED_EXCLUDED_COLUMNS,
  serializeCsv,
  stripColumns,
  toShippedCsv,
} from "./rule-table-snapshot.mjs";

describe("serializeCsv", () => {
  // Why this test matters: the strip re-serializes the whole sheet, so the
  // writer must reproduce a real export byte for byte, or a re-import would
  // change rows it never meant to touch.
  it("round-trips the checked-in snapshot exactly", () => {
    const trailingNewline = DEFAULT_RULE_TABLE_CSV.endsWith("\n");
    expect(
      serializeCsv(parseCsv(DEFAULT_RULE_TABLE_CSV), { trailingNewline }),
    ).toBe(DEFAULT_RULE_TABLE_CSV);
  });

  // Why this test matters: quoted newlines and doubled quotes are what the
  // live sheet actually contains; a naive join would break the row structure.
  it("quotes only fields that need it", () => {
    expect(serializeCsv([["a", "b,c", 'say "hi"', "x\ny"]])).toBe(
      'a,"b,c","say ""hi""","x\ny"\n',
    );
  });
});

describe("stripColumns", () => {
  // Why this test matters: the column must go from every row, including rows
  // whose quoted fields span several lines.
  it("drops a column from the header and every row", () => {
    const csv = 'id,Count,Description,walkable\nx,"1 2\n3%","a, b",2\n';
    expect(stripColumns(csv, ["Description"])).toBe(
      'id,Count,walkable\nx,"1 2\n3%",2\n',
    );
  });

  // Why this test matters: a renamed sheet column must fail loudly instead of
  // shipping under its new name.
  it("throws when a named column is absent", () => {
    expect(() => stripColumns("id,walkable\nx,1\n", ["Description"])).toThrow(
      /not in the sheet header/,
    );
  });
});

describe("toShippedCsv", () => {
  // Why this test matters: this is the exact transform the importer applies;
  // it must drop the excluded columns (the usage counts and the wiki columns,
  // all OSM-derived) and the id-less rows (spacers and a pasted
  // usage-statistics block).
  it("drops excluded columns and rows without an id", () => {
    const csv =
      'id,Key,Count,w,Description,walkable\nx_y,x,"5\n1%",yes,wiki text,2\n,,339 789,,,\n';
    expect(toShippedCsv(csv)).toBe("id,Key,walkable\nx_y,x,2\n");
  });

  // Why this test matters: without an id column every row would be dropped
  // and the snapshot would ship empty.
  it("throws when the header has no id column", () => {
    expect(() => toShippedCsv("Count,w,Description,walkable\n,,,1\n")).toThrow(
      /no id column/,
    );
  });
});

describe("renderSnapshotModule", () => {
  // Why this test matters: the generated module is what the package imports;
  // it must expose the CSV verbatim and name what was left out.
  it("embeds the CSV and records the dropped columns", () => {
    const source = renderSnapshotModule({
      csv: "id,walkable\nx,1\n",
      version: "2026-01-02",
      sourceUrl: "https://example.invalid/sheet.csv",
    });
    expect(source).toContain(
      'export const DEFAULT_RULE_TABLE_CSV = "id,walkable\\nx,1\\n";',
    );
    expect(source).toContain(
      'export const DEFAULT_RULE_TABLE_VERSION = "2026-01-02";',
    );
    expect(source).toContain(
      `Columns not shipped: ${SHIPPED_EXCLUDED_COLUMNS.join(", ")}`,
    );
  });
});
