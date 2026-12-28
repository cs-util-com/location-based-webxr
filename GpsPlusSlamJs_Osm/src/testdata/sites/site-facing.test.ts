import { describe, expect, it } from "vitest";

import { enuFrameAt } from "../../mesh/enu.js";
import { facingYaws, normalYaw } from "../../mesh/facing.js";
import { isPoiNode, poiKind } from "../../mesh/poi.js";
import { compassYawRad } from "../../mesh/street-furniture.js";
import { parseOverpassJson } from "../../model/overpass-parser.js";
import { CORPUS_SITES } from "../../places/sites.js";
import { loadSite } from "../../test-utils/load-fixtures.js";

/**
 * WHY THIS TEST MATTERS. The facing rule is a guess about how people place
 * things, and a sign error turns every object its back to the path without
 * failing anything. So the objects whose `direction` a mapper wrote down are
 * asked what the rule would have said without it. The corpus holds only nine,
 * enough to catch a sign; `facing.ts.md` has the count over ten cities.
 */
describe("the facing rule against mapped directions", () => {
  it("is right for more than half, where chance gives a quarter", () => {
    let right = 0;
    let opposite = 0;
    let total = 0;
    for (const site of CORPUS_SITES) {
      const { features } = parseOverpassJson(loadSite(site.id).payload);
      const frame = enuFrameAt(site.position);
      const tagged = features.flatMap((f) => {
        const yaw = compassYawRad(f.tags["direction"]);
        const kind = poiKind(f.tags);
        if (f.type !== "node" || !isPoiNode(f)) return [];
        if (yaw === undefined || kind === undefined) return [];
        return [{ kind, position: frame.toEnu(f.position), yaw }];
      });
      facingYaws(tagged, [...features], frame).forEach((guess, i) => {
        if (guess === undefined) return;
        const off = normalYaw(guess - tagged[i]!.yaw);
        const apart = Math.min(off, 2 * Math.PI - off);
        total++;
        if (apart <= Math.PI / 4) right++;
        if (apart >= (3 * Math.PI) / 4) opposite++;
      });
    }
    expect(total).toBeGreaterThanOrEqual(9);
    expect(right).toBeGreaterThan(total / 2);
    expect(opposite).toBeLessThan(total / 4);
  });
});
