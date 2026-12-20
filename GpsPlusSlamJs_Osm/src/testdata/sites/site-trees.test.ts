import { describe, expect, it } from "vitest";

import { CORPUS_SITES } from "../../places/sites.js";
import { loadSite } from "../../test-utils/load-fixtures.js";
import { parseOverpassJson } from "../../model/overpass-parser.js";
import { enuFrameAt } from "../../mesh/enu.js";
import { buildTrees } from "../../mesh/trees.js";

/**
 * WHY THIS TEST MATTERS. Tree classification operates on real-world OSM
 * tagging: the Heidelberg extract holds 54 mapped trees, 53 classified as
 * broadleaved and 1 as neutral (its `leaf_type` is outside the vocabulary).
 * Unit tests over invented tags prove the lookup table; the corpus extract
 * proves the classifier handles real tagging as expected. A count, not a
 * pixel: it survives a palette change.
 */
describe("Heidelberg tree classification", () => {
  const site = CORPUS_SITES.find((s) => s.id === "heidelberg-altstadt");
  if (site === undefined) throw new Error("heidelberg-altstadt not in corpus");
  const features = parseOverpassJson(loadSite(site.id).payload).features;
  const trees = buildTrees(features, { frame: enuFrameAt(site.position) });

  it("has 54 trees, 53 broadleaved and 1 in the neutral form", () => {
    expect(trees).toHaveLength(54);
    const byVariant = new Map<string, number>();
    for (const t of trees) {
      byVariant.set(t.variant, (byVariant.get(t.variant) ?? 0) + 1);
    }
    expect(Object.fromEntries(byVariant)).toEqual({
      broadleaved: 53,
      unknown: 1,
    });
  });
});
