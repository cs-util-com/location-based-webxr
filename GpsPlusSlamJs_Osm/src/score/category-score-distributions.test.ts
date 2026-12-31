/**
 * What every category's scores look like: the evidence for one shared top of the
 * colour ramp (`HEAT_CAP` of the demo, 1e4).
 *
 * A cap chosen from one category would be the same mistake as one chosen from one
 * place, so all of them are measured, at two sites.
 *
 * Percentage of scored cells above each threshold, the cells around the middle of
 * each site, with the rule table of 2026-12-31.
 *
 * **Cologne Cathedral** (n = 930):
 *
 * | category | max | >1 | >10 | >1e3 | >1e4 |
 * | --- | ---: | ---: | ---: | ---: | ---: |
 * | battleArea | 1.9e6 | 60.8 | 32.7 | 1.6 | 0.5 |
 * | spawnPoint | 7.3e5 | 62.9 | 34.9 | 2.0 | 0.8 |
 * | treasureReward | 2.3e4 | 62.2 | 22.0 | 0.9 | 0.1 |
 * | restingArea | 1.3e6 | 62.7 | 33.3 | 1.6 | 0.5 |
 * | questGiver | 2.5e5 | 61.4 | 34.8 | 1.2 | 0.5 |
 * | **walkable** | 5.2e13 | 64.1 | 41.8 | 33.7 | **17.2** |
 *
 * **Heidelberg Altstadt** (n = 931):
 *
 * | category | max | >1 | >10 | >1e3 | >1e4 |
 * | --- | ---: | ---: | ---: | ---: | ---: |
 * | battleArea | 5.0e11 | 24.0 | 21.3 | 7.8 | 4.1 |
 * | spawnPoint | 2.8e12 | 26.0 | 19.4 | 8.5 | 5.2 |
 * | treasureReward | 4.5e11 | 26.7 | 18.8 | 5.9 | 1.7 |
 * | restingArea | 5.0e11 | 24.5 | 21.5 | 8.1 | 4.1 |
 * | questGiver | 2.4e11 | 26.3 | 19.4 | 8.3 | 5.3 |
 * | **walkable** | 7.5e18 | 32.2 | 29.0 | 23.5 | **11.0** |
 *
 * Three things follow, and together they say that one cap fits every category:
 *
 * - **The five other categories are one distribution repeated.** At each site they
 *   lie within a few points of each other above the cap, so a table of caps would
 *   be five nearly identical rows.
 * - **`walkable` is the outlier at both sites,** with at least twice as many cells
 *   above 1e4 as any other category. If one ever earns its own cap it is this one,
 *   and 1e4 is the number that was chosen for it.
 * - **1e4 clips at most 5.3 % of every other category,** less than the 11.0 % and
 *   17.2 % it clips of `walkable`.
 *
 * A fixed ramp does not leave the weaker categories in its dark end either: it is
 * logarithmic, and every category reaches its top at both sites.
 *
 * @see corpus-score-distribution.test.ts for what else rests on `walkable`.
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

/** Every category the shipped rule table declares. */
const CATEGORIES = TABLE.categories;

/** The shipped cap, and the thing under test here. */
const CAP = 1e4;

/** Every cell's scores at one corpus site, per category, sorted ascending. */
function scoresAt(siteId: string): Map<string, number[]> {
  const site = CORPUS_SITES.find((candidate) => candidate.id === siteId);
  if (site === undefined) throw new Error(`no corpus site ${siteId}`);
  const features = parseOverpassJson(loadSite(site.id).payload).features;

  const index = new AffordanceIndex({ table: TABLE });
  index.acceptTile({
    tile: toFetchTile(
      latLngToCell(site.position.lat, site.position.lng, AFFORDANCE_RES),
    ),
    features,
    schemaVersion: OVERPASS_SCHEMA_VERSION,
    fetchedAt: 0,
    sourceId: `fixture:${site.id}`,
    skipped: [],
  });
  // A POSITION, not a chunk id — `update` re-derives the chunk itself.
  index.update(site.position);

  const byCategory = new Map<string, number[]>(
    CATEGORIES.map((category) => [category, []]),
  );
  for (const cell of index.scoresByCell().values()) {
    for (const category of CATEGORIES) {
      const score = cell.scores[category];
      if (typeof score === "number" && Number.isFinite(score)) {
        byCategory.get(category)?.push(score);
      }
    }
  }
  for (const scores of byCategory.values()) scores.sort((a, b) => a - b);
  return byCategory;
}

const COLOGNE = scoresAt("cologne-cathedral");
const HEIDELBERG = scoresAt("heidelberg-altstadt");
const SITES = [
  ["Cologne", COLOGNE],
  ["Heidelberg", HEIDELBERG],
] as const;

/** Fraction of scores strictly above `threshold`. */
function above(scores: readonly number[], threshold: number): number {
  return scores.filter((score) => score > threshold).length / scores.length;
}

function scoresFor(
  site: ReadonlyMap<string, number[]>,
  category: string,
): readonly number[] {
  return site.get(category) ?? [];
}

/** The other five — `walkable` is measured separately and behaves differently. */
const OTHERS = CATEGORIES.filter((category) => category !== "walkable");

describe("every category, not just walkable", () => {
  it("scores every declared category at both sites", () => {
    // Guards the guard: a category the scorer silently skipped would make every
    // statement below vacuously true for it, and this whole file exists because
    // measuring one category and generalising was the original mistake.
    expect(CATEGORIES).toContain("walkable");
    expect(OTHERS.length).toBeGreaterThan(3);
    for (const [, site] of SITES) {
      for (const category of CATEGORIES) {
        expect(scoresFor(site, category).length).toBeGreaterThan(500);
      }
    }
  });

  it("clips at most a few per cent of every category except walkable", () => {
    // Why this test matters: a clipped cell looks like every other clipped cell, so
    // the cap may cost the categories it was not chosen for only a little.
    // Measured at most 5.3 % (questGiver at Heidelberg), about half of what it
    // costs `walkable` there. The limit lies just above that, so that the next
    // table which clips more is looked at and not waved through.
    for (const [, site] of SITES) {
      for (const category of OTHERS) {
        expect(above(scoresFor(site, category), CAP)).toBeLessThan(0.06);
      }
    }
  });

  it("shows walkable as the outlier that the cap was chosen for", () => {
    // If any category ever earns its own cap it is this one — it has the fattest
    // tail at BOTH sites, which is what makes "the cap is a walkable decision"
    // true rather than an accident of which category was measured first.
    for (const [, site] of SITES) {
      const walkable = above(scoresFor(site, "walkable"), CAP);
      for (const category of OTHERS) {
        expect(walkable).toBeGreaterThan(above(scoresFor(site, category), CAP));
      }
    }
  });

  it("keeps the five non-walkable categories within a few points of each other", () => {
    // WHY A PER-CATEGORY TABLE WOULD BE FIVE IDENTICAL ROWS. They are the same
    // distribution, so the extra structure would carry no information — which is
    // the whole argument for a single constant over a table.
    for (const [, site] of SITES) {
      const fractions = OTHERS.map((category) =>
        above(scoresFor(site, category), CAP),
      );
      const spread = Math.max(...fractions) - Math.min(...fractions);
      expect(spread).toBeLessThan(0.04);
    }
  });

  it("leaves the weakest category using most of the ramp, not a dark corner", () => {
    // Why this test matters: a fixed scale could leave a weak category uniformly
    // dark. The ramp is logarithmic, and the weakest maximum at Cologne, the
    // harder site, is 2.3e4 (treasureReward), above the top of the ramp.
    //
    // Asserted on the position on the ramp and not on the raw maximum, because
    // the position is what a reader sees. Below 0.6 a category would never get
    // past the middle colours.
    for (const category of OTHERS) {
      const max = scoresFor(COLOGNE, category).at(-1) ?? 0;
      const rampFraction = Math.log10(max) / Math.log10(CAP);
      expect(rampFraction).toBeGreaterThan(0.6);
    }
  });
});
