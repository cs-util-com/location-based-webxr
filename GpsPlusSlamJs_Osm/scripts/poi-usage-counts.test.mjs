import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { parseCsvObjects } from "../src/rules/csv.ts";
import { POI_MODEL_LIMIT, POI_MODELS } from "../src/mesh/poi-models.ts";
import { POI_KEYS } from "../src/mesh/poi.ts";
import { parseUsageCount, toUsageCountsCsv } from "./poi-usage-counts.mjs";

const COUNTS_CSV = readFileSync(
  new URL("./__test-fixtures__/poi-usage-counts.csv", import.meta.url),
  "utf8",
);

/**
 * The `limit` most common POI kinds in a counts CSV, as `key=value`.
 *
 * Only the keys a POI marker is placed for are eligible, `no` (the tag's own
 * negation) and empty values never are, the first duplicate wins, and ties
 * break on the kind string so the ranking is total.
 */
function rankPoiKinds(countsCsv, limit) {
  const eligible = new Set(POI_KEYS);
  const seen = new Map();
  for (const { Key: key, Value: value, Count } of parseCsvObjects(countsCsv)
    .rows) {
    const count = Number(Count);
    if (!eligible.has(key) || value === "" || value === "no") continue;
    const kind = `${key}=${value}`;
    if (count > 0 && !seen.has(kind)) seen.set(kind, count);
  }
  return [...seen]
    .sort(([a, ca], [b, cb]) => cb - ca || a.localeCompare(b))
    .slice(0, limit)
    .map(([kind]) => kind);
}

describe("the POI model registry against the captured usage counts", () => {
  // Why this test matters: the models are committed rather than derived at
  // runtime, so something has to notice when a re-import moves a kind in or
  // out of the fifty. A ranked kind with no model falls back to no marker; a
  // model outside the fifty is work spent on a rare tag.
  it("covers exactly the most common eligible kinds", () => {
    const ranked = rankPoiKinds(COUNTS_CSV, POI_MODEL_LIMIT);
    expect(ranked).toHaveLength(POI_MODEL_LIMIT);
    expect([...POI_MODELS.keys()].sort()).toEqual(ranked.sort());
  });

  // Why this test matters: the fixture keeps the rows of every key, not only
  // the eligible ones, so a change to which keys get a marker re-ranks here.
  it("ranks only eligible keys from a file that holds others too", () => {
    const keys = new Set(
      parseCsvObjects(COUNTS_CSV).rows.map((row) => row["Key"]),
    );
    expect(keys.has("building")).toBe(true);
    expect(
      rankPoiKinds(COUNTS_CSV, Infinity).some((k) => /^building=/.test(k)),
    ).toBe(false);
  });

  // Why this test matters: equal counts must not swap places between runs, or
  // the boundary at fifty would look like it had drifted.
  it("breaks ties on the kind and skips negations and duplicates", () => {
    const csv =
      "Key,Value,Count\namenity,b,5\namenity,a,5\namenity,no,9\namenity,a,1\nbuilding,c,99\n";
    expect(rankPoiKinds(csv, 10)).toEqual(["amenity=a", "amenity=b"]);
  });
});

describe("parseUsageCount", () => {
  // Why this test matters: the sheet writes `"6 109 792\n30.12%"`. `Number`
  // gives NaN, and reading the second line as digits would give 3012.
  it("reads the space-grouped number and ignores the percentage", () => {
    expect(parseUsageCount("6 109 792\n30.12%")).toBe(6109792);
    // Non-breaking and narrow no-break spaces, as spreadsheet exports group.
    const nbsp = String.fromCodePoint(0xa0);
    const narrow = String.fromCodePoint(0x202f);
    expect(parseUsageCount(`1${nbsp}234${narrow}5`)).toBe(12345);
  });

  // Why this test matters: a cell that is not a count must not rank as zero
  // or as some other number.
  it("returns undefined for anything that is not a count", () => {
    expect(parseUsageCount(undefined)).toBeUndefined();
    expect(parseUsageCount("")).toBeUndefined();
    expect(parseUsageCount("lots")).toBeUndefined();
  });
});

describe("toUsageCountsCsv", () => {
  // Why this test matters: this is what the importer writes; it must keep
  // only id rows with a readable count, as plain integers.
  it("projects Key, Value and Count and drops rows it cannot rank", () => {
    const csv =
      'id,Key,Value,Count,walkable\nshop_x,shop,x,"1 234\n3%",1\nshop_y,shop,y,,1\n,,,"339 789",\n';
    expect(toUsageCountsCsv(csv)).toBe("Key,Value,Count\nshop,x,1234\n");
  });

  // Why this test matters: a renamed sheet column must fail the import
  // rather than write an empty counts file.
  it("throws when a column is missing", () => {
    expect(() => toUsageCountsCsv("id,Key,Value\nx,a,b\n")).toThrow(
      /"Count" not in the sheet header/,
    );
  });
});
