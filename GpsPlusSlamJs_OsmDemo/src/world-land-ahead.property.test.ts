/**
 * Why this test matters: these addresses are written by hand arithmetic. One
 * tile outside its level's grid answers 404, and one that does not hold the
 * place is a download nobody uses, at whatever place that happens to be.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { landAheadUrls } from "./world-land-ahead.js";

/** Even over the range: most plain doubles lie next to zero. */
const degrees = (max: number) =>
  fc.oneof(
    fc.integer({ min: -max * 1e6, max: max * 1e6 }).map((i) => i / 1e6),
    fc.double({ min: -max, max, noNaN: true }),
  );
const place = fc.record({ lat: degrees(90), lng: degrees(180) });
const distanceM = fc.double({ min: 1, max: 1e8, noNaN: true });
const tileOf = (url: string) =>
  /\/(\d+)\/(\d+)\/(\d+)\.\w+$/.exec(url)!.slice(1).map(Number);

describe("the land's tiles at any place", () => {
  it("lie in their level's grid, each once, and hold the place", () => {
    fc.assert(
      fc.property(place, distanceM, (at, m) => {
        const urls = landAheadUrls(at, m);
        expect(new Set(urls).size).toBe(urls.length);
        const tiles = urls.map(tileOf);
        for (const [z, x, y] of tiles) {
          for (const i of [x!, y!]) {
            expect(Number.isInteger(i)).toBe(true);
            expect(i).toBeGreaterThanOrEqual(0);
            expect(i).toBeLessThan(2 ** z!);
          }
        }
        // The tile the place lies in, by another formula than the code's. On a
        // tile's edge the two round to different sides and both tiles hold the
        // place, so the last digits of the share do not count.
        const s = Math.sin(
          (Math.min(85.05, Math.max(-85.05, at.lat)) * Math.PI) / 180,
        );
        const across = (at.lng + 180) / 360;
        const down = 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
        const holds = (share: number, i: number, z: number) =>
          share >= i / 2 ** z - 1e-12 && share <= (i + 1) / 2 ** z + 1e-12;
        for (const level of new Set(tiles.map((t) => t[0]!))) {
          expect(
            tiles.some(
              ([z, x, y]) =>
                z === level && holds(across, x!, z) && holds(down, y!, z),
            ),
            `level ${level}`,
          ).toBe(true);
        }
      }),
      // A hair north of the equator, where the two formulas round apart.
      { examples: [[{ lat: 6.361109362927034e-15, lng: 0 }, 1]] },
    );
  });
});
