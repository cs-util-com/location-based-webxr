/**
 * Why this test matters: these addresses are written by hand arithmetic. One
 * tile outside its level's grid answers 404, and one that does not hold the
 * place is a download nobody uses, at whatever place that happens to be.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { landAheadUrls } from "./world-land-ahead.js";

const place = fc.record({
  lat: fc.double({ min: -90, max: 90, noNaN: true }),
  lng: fc.double({ min: -180, max: 180, noNaN: true }),
});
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
        // The tile the place lies in, by the usual formula.
        const s = Math.sin(
          (Math.min(85.05, Math.max(-85.05, at.lat)) * Math.PI) / 180,
        );
        const across = Math.min(1 - 1e-12, (at.lng + 180) / 360);
        const down = 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
        for (const z of new Set(tiles.map((t) => t[0]!))) {
          const own = [Math.floor(across * 2 ** z), Math.floor(down * 2 ** z)];
          expect(
            tiles.filter((t) => t[0] === z).map((t) => t.slice(1)),
          ).toContainEqual(own);
        }
      }),
    );
  });
});
