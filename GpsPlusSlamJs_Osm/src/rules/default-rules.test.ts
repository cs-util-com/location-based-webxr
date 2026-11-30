import { parseCsv } from "./csv.js";
import { DEFAULT_RULE_TABLE_CSV } from "./default-rules.js";

describe("the shipped rule-table snapshot", () => {
  // Why this test matters: this snapshot is bundled into the npm package, and a
  // published version can never be replaced. The sheet's `Description` column
  // holds text copied from the OpenStreetMap wiki (CC BY-SA) and `w` its
  // wiki-page marker, and `Count` holds worldwide usage counts from taginfo;
  // all three are OSM-derived and stripped at generation, so a re-import that
  // forgets the strip fails here before anything is packed.
  it("has no Description, w or Count column", () => {
    const header = parseCsv(DEFAULT_RULE_TABLE_CSV)[0] ?? [];
    // Not vacuous: the scoring columns the parser needs are still there.
    expect(header).toEqual(expect.arrayContaining(["id", "Key", "walkable"]));
    expect(header).not.toContain("Description");
    expect(header).not.toContain("w");
    expect(header).not.toContain("Count");
  });

  // Why this test matters: below the table the sheet holds id-less rows,
  // among them a pasted block of tag-usage statistics; none of them is a rule,
  // so none of them ships.
  it("has no row without an id", () => {
    const [header, ...rows] = parseCsv(DEFAULT_RULE_TABLE_CSV);
    const id = header!.indexOf("id");
    expect(rows.length).toBeGreaterThan(700);
    expect(rows.filter((row) => (row[id] ?? "").trim() === "")).toEqual([]);
  });

  // Why this test matters: a column removed from the header but not from the
  // rows would shift every score one column left, silently.
  it("keeps every row as wide as its header", () => {
    const [header, ...rows] = parseCsv(DEFAULT_RULE_TABLE_CSV);
    const widths = new Set(rows.map((row) => row.length));
    expect([...widths]).toEqual([header!.length]);
  });
});
