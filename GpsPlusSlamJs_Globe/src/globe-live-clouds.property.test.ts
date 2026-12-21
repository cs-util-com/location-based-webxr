/**
 * Why these tests matter: the live clouds' arithmetic turns any grey level
 * of a satellite picture, at any latitude, into the cover every cloud
 * reader samples. The unit tests pin chosen points; these hold for all of
 * them:
 * - the cover and the polar weight stay in [0, 1] (a value outside would
 *   overdrive the cloud shaders);
 * - a colder (brighter) pixel never has less cover, and a place nearer a
 *   pole never has more of the live picture;
 * - north and south are treated alike;
 * - the composed cover lies between the fixed map's and the live one, and
 *   is the fixed map's alone where the picture has no data.
 */

import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  LIVE_CLOUDS,
  liveCloudCover,
  liveComposedCover,
  livePolarWeight,
} from "./globe-live-clouds.js";

const grey = fc.double({ min: 0, max: 255, noNaN: true });
const lat = fc.double({ min: -90, max: 90, noNaN: true });
const share = fc.double({ min: 0, max: 1, noNaN: true });

describe("liveCloudCover, for every grey level", () => {
  it("stays in [0, 1] and never falls as the grey rises", () => {
    fc.assert(
      fc.property(grey, grey, (a, b) => {
        const [lo, hi] = a <= b ? [a, b] : [b, a];
        const cLo = liveCloudCover(lo);
        const cHi = liveCloudCover(hi);
        expect(cLo).toBeGreaterThanOrEqual(0);
        expect(cHi).toBeLessThanOrEqual(1);
        expect(cHi).toBeGreaterThanOrEqual(cLo);
      }),
    );
  });
});

describe("livePolarWeight, for every latitude", () => {
  it("stays in [0, 1], is the same north and south, and never grows toward a pole", () => {
    fc.assert(
      fc.property(lat, lat, (a, b) => {
        const w = livePolarWeight(a);
        expect(w).toBeGreaterThanOrEqual(0);
        expect(w).toBeLessThanOrEqual(1);
        expect(livePolarWeight(-a)).toBe(w);
        const [near, far] = Math.abs(a) <= Math.abs(b) ? [a, b] : [b, a];
        expect(livePolarWeight(far)).toBeLessThanOrEqual(livePolarWeight(near));
      }),
    );
  });
});

describe("liveComposedCover, for every place", () => {
  it("lies between the fixed and the live cover, and is the fixed one where there is no data", () => {
    fc.assert(
      fc.property(share, grey, grey, lat, (fixed, g, near, latDeg) => {
        const nearMax = Math.max(g, near);
        const c = liveComposedCover(fixed, g, nearMax, latDeg);
        const live = liveCloudCover(g);
        const eps = 1e-12;
        expect(c).toBeGreaterThanOrEqual(Math.min(fixed, live) - eps);
        expect(c).toBeLessThanOrEqual(Math.max(fixed, live) + eps);
        expect(liveComposedCover(fixed, g, nearMax, -latDeg)).toBe(c);
        const noData = nearMax >= LIVE_CLOUDS.noDataGrey;
        expect(!noData || Math.abs(c - fixed) < eps).toBe(true);
      }),
    );
  });
});
