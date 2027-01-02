/**
 * What the `walkable` scores look like over real map data.
 *
 * Two decisions rest on the shape of this distribution: which gate can tell good
 * ground from any ground, and how several cells are summed up into one number.
 * The assertions fail when the rule table or the scorer changes that shape, which
 * is when both have to be looked at again.
 *
 * Measured with the rule table of 2026-12-31, the cells around the middle of each
 * site:
 *
 * - **Cologne Cathedral** (n = 930): p05 = 0, p50 = 10, p90 = 5.2e4, p99 = 4.7e8,
 *   max = 5.2e13. 64.1 % score above 1, 61.3 % above 9 and 9.7 % above 1e5.
 * - **Heidelberg Altstadt** (n = 931): p05 = 0, p50 = 0.8, p90 = 9.4e4,
 *   p99 = 3.1e9, max = 7.5e18. 32.2 % score above 1, 29.0 % above 9 and 10.0 %
 *   above 1e5.
 *
 * **`heat > 9` is in the bulk, not the tail.** The gate of the C# reference
 * accepts 29 % of all ground at one site and 61 % at the other. It tells mapped
 * ground from unmapped, and a climb has to find the good spot. The C# number is a sum over
 * nine cells that start at 1, so 9 means something else for a single cell here.
 *
 * **The highest score lies 13 orders of magnitude above the median at Cologne and
 * 19 at Heidelberg,** because a product of factors compounds. A sum over the
 * children of a coarse cell is therefore nearly its largest child, and an
 * arithmetic mean is the same number divided by a child count that varies with
 * pentagons. A genuine average has to be geometric, the mean of the logs.
 *
 * **What one factor does to the top:** with `bicycle=yes` at 0.2 instead of 1, and
 * all else equal, the maximum is 25 times lower at both sites, because two such
 * ways cover that cell. An order of magnitude at the top says little about a place.
 *
 * Features below the surface are not scored (`model/below-surface.ts`). Without
 * that the underground lines of Cologne take the streets above them to 0.
 */

import { describe, expect, it } from "vitest";
import { latLngToCell } from "h3-js";

import { AffordanceIndex } from "./affordance-index.js";
import { DEFAULT_RULE_TABLE_CSV } from "../rules/default-rules.js";
import { parseRuleTable } from "../rules/rule-table.js";
import { parseOverpassJson } from "../model/overpass-parser.js";
import { loadSite } from "../test-utils/load-fixtures.js";
import { CORPUS_SITES } from "../places/sites.js";
import { OVERPASS_SCHEMA_VERSION } from "../source/overpass-query.js";
import { AFFORDANCE_RES, toFetchTile } from "../spatial/resolutions.js";

const TABLE = parseRuleTable(DEFAULT_RULE_TABLE_CSV, {
  source: "snapshot",
  fetchedAt: 0,
});

/** Every walkable score at one corpus site, sorted ascending. */
function scoresFor(siteId: string): number[] {
  const site = CORPUS_SITES.find((candidate) => candidate.id === siteId);
  if (site === undefined) throw new Error(`no corpus site ${siteId}`);
  const features = parseOverpassJson(loadSite(site.id).payload).features;

  const index = new AffordanceIndex({ table: TABLE });
  const centreCell = latLngToCell(
    site.position.lat,
    site.position.lng,
    AFFORDANCE_RES,
  );
  index.acceptTile({
    tile: toFetchTile(centreCell),
    features,
    schemaVersion: OVERPASS_SCHEMA_VERSION,
    fetchedAt: 0,
    sourceId: `fixture:${site.id}`,
    skipped: [],
  });
  // A POSITION, not a chunk id — `update` re-derives the chunk itself.
  index.update(site.position);

  const scores: number[] = [];
  for (const cell of index.scoresByCell().values()) {
    const score = cell.scores["walkable"];
    if (typeof score === "number" && Number.isFinite(score)) scores.push(score);
  }
  return scores.sort((a, b) => a - b);
}

/** The value at a quantile of a sorted array. */
function at(sorted: number[], quantile: number): number {
  if (sorted.length === 0) return Number.NaN;
  const index = Math.min(
    sorted.length - 1,
    Math.floor(sorted.length * quantile),
  );
  return sorted[index] ?? Number.NaN;
}

/** What fraction of scores exceed `threshold`. */
function fractionAbove(sorted: number[], threshold: number): number {
  return sorted.filter((score) => score > threshold).length / sorted.length;
}

const COLOGNE = scoresFor("cologne-cathedral");
const HEIDELBERG = scoresFor("heidelberg-altstadt");

describe("the corpus score distribution", () => {
  it("scores enough cells at both sites for the sample to mean anything", () => {
    // Guards the guard: a fixture that scored nothing would make every
    // assertion below vacuously true.
    expect(COLOGNE.length).toBeGreaterThan(500);
    expect(HEIDELBERG.length).toBeGreaterThan(500);
  });

  it("has a median above the identity at one site and not at the other", () => {
    // Why this test matters: 10 at Cologne, the factor of a pedestrian square, and
    // 0.8 at Heidelberg, where the typical cell lies just below the identity.
    // A Cologne median at or below 1 is the sign that underground lines take the
    // streets above them to 0.
    expect(at(HEIDELBERG, 0.5)).toBeLessThanOrEqual(1);
    expect(at(COLOGNE, 0.5)).toBeGreaterThan(1);
  });

  it("spans at least nine orders of magnitude", () => {
    // Why this test matters: with this spread a sum over a coarse cell's children
    // is its largest child to within a rounding error, so sum, max and mean are
    // one statistic and two scalings of it. Measured: 12.7 orders between median
    // and maximum at Cologne, 19.0 at Heidelberg. The limits say from where on
    // the conclusion holds, not what was measured.
    const top = COLOGNE[COLOGNE.length - 1] ?? 0;
    const p50 = at(COLOGNE, 0.5);
    expect(p50).toBeGreaterThan(0);
    expect(Math.log10(top / p50)).toBeGreaterThan(9);
    const heidelbergTop = HEIDELBERG[HEIDELBERG.length - 1] ?? 0;
    expect(Math.log10(heidelbergTop / at(HEIDELBERG, 0.5))).toBeGreaterThan(10);
  });

  it("shows `heat > 9` selecting the BULK of the ground, not the tail", () => {
    // Why this test matters: it is the reason the C# gate cannot be taken over as
    // a number for one cell. It accepts 61.3 % of Cologne and 29.0 % of
    // Heidelberg, so a climb gated on it would accept very nearly anywhere.
    expect(fractionAbove(COLOGNE, 9)).toBeGreaterThan(0.2);
    expect(fractionAbove(HEIDELBERG, 9)).toBeGreaterThan(0.2);
  });

  it("would need a threshold four orders of magnitude higher to select a tail", () => {
    // Why this test matters: it says what an absolute gate for "unusually good"
    // would have to be. 1e5 selects 9.7 % at Cologne where 9 selects 61.3 %.
    //
    // The better answer is probably no absolute number: a quantile of the scores
    // around one place carries the same intent and does not have to be derived
    // for every city, since the medians of these two differ by a factor of 12.
    expect(at(COLOGNE, 0.99)).toBeGreaterThan(1e5);
    expect(fractionAbove(COLOGNE, 1e5)).toBeLessThan(0.1);
    expect(
      fractionAbove(COLOGNE, 9) / fractionAbove(COLOGNE, 1e5),
    ).toBeGreaterThan(5);
  });

  it("pins the order of magnitude of the maximum", () => {
    // Why this test matters: `heat-colours.ts.md` of the demo names the maximum as
    // the cost of a fixed top of the colour ramp, and the limits above pass at
    // nearly any maximum. Measured: 5.2e13 (13.7) and 7.5e18 (18.9). A range, so
    // that a new row in the table passes and a drift by an order of magnitude or
    // so does not.
    const cologneMax = COLOGNE[COLOGNE.length - 1] ?? 0;
    expect(Math.log10(cologneMax)).toBeGreaterThan(13);
    expect(Math.log10(cologneMax)).toBeLessThan(15);

    const heidelbergMax = HEIDELBERG[HEIDELBERG.length - 1] ?? 0;
    expect(Math.log10(heidelbergMax)).toBeGreaterThan(18);
    expect(Math.log10(heidelbergMax)).toBeLessThan(20);
  });

  it("differs enough between the two sites to rule out one global constant", () => {
    // Why this test matters: a gate tuned at one site is wrong at the other. The
    // medians are 10 and 0.8, a factor of 12.5.
    const ratio = at(COLOGNE, 0.5) / at(HEIDELBERG, 0.5);
    expect(ratio).toBeGreaterThan(4);
  });
});
