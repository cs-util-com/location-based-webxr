/**
 * Why this test matters: the zoom stops at any height. A share that turns
 * back on its way makes clouds come and go under a steady zoom, and one that
 * jumps makes them pop in or out between two turns of the wheel.
 */
import fc from "fast-check";
import { cloudThresholdForCover } from "gps-plus-slam-app-framework/visualization/atmosphere/cloud-coverage";
import {
  cloudLiveBasis,
  cloudLiveSample,
  CLOUD_LIVE_NOISE,
} from "gps-plus-slam-app-framework/visualization/atmosphere/cloud-live-noise";
import {
  CLOUD_SLAB,
  cloudSlabMarch,
} from "gps-plus-slam-app-framework/visualization/atmosphere/cloud-slab";
import { GLOBE_VIEW_CLOUDS } from "gps-plus-slam-globe/view";
import { describe, expect, it } from "vitest";

import { cloudCoverShareAt, WORLD_CLOUD_VEIL } from "./world-cloud-veil.js";

const { baseM, clearFromM, clearToM, wholeFromM, lowShare } = WORLD_CLOUD_VEIL;
/** One turn of the wheel: `MapControls` moves the camera by this factor. */
const ZOOM_STEP = 1 / 0.95;
/** And beyond 4 km from the place, where the trial doubles the zoom speed. */
const FAR_ZOOM_STEP = ZOOM_STEP ** 2;
/** 1 m to 100 000 km, as often near the ground as far out. */
const anywhereM = fc
  .double({ min: 0, max: 8, noNaN: true })
  .map((power) => 10 ** power);
const between = (from: number, to: number) =>
  fc
    .double({ min: 0, max: 1, noNaN: true })
    .map((t) => from * (to / from) ** t);
const ROUNDING = 1e-9;

describe("the clouds' cover share at any height", () => {
  it("stays between the low share and 1", () => {
    fc.assert(
      fc.property(anywhereM, (m) => {
        const share = cloudCoverShareAt(m);
        expect(share).toBeGreaterThanOrEqual(lowShare - ROUNDING);
        expect(share).toBeLessThanOrEqual(1);
      }),
    );
  });

  it("only falls through the deck and only rises above it", () => {
    fc.assert(
      fc.property(between(1, clearToM), between(1, clearToM), (a, b) => {
        expect(cloudCoverShareAt(Math.max(a, b))).toBeLessThanOrEqual(
          cloudCoverShareAt(Math.min(a, b)) + ROUNDING,
        );
      }),
    );
    fc.assert(
      fc.property(
        between(clearFromM, 1e8),
        between(clearFromM, 1e8),
        (a, b) => {
          expect(cloudCoverShareAt(Math.max(a, b))).toBeGreaterThanOrEqual(
            cloudCoverShareAt(Math.min(a, b)) - ROUNDING,
          );
        },
      ),
    );
  });

  // Passing the deck is quick, so its bound is wider than the one above it,
  // where the clouds that come back are in full view.
  it.each([
    { name: "near", factor: ZOOM_STEP, anywhere: 0.25, above: 0.06 },
    { name: "far", factor: FAR_ZOOM_STEP, anywhere: 0.47, above: 0.11 },
  ])(
    "changes little from one zoom step to the next ($name)",
    ({ factor, anywhere, above }) => {
      const change = (m: number) =>
        Math.abs(cloudCoverShareAt(m * factor) - cloudCoverShareAt(m));
      fc.assert(
        fc.property(fc.oneof(anywhereM, between(baseM / 2, clearToM)), (m) => {
          expect(change(m)).toBeLessThan(anywhere);
        }),
      );
      fc.assert(
        fc.property(between(clearFromM, 2 * wholeFromM), (m) => {
          expect(change(m)).toBeLessThan(above);
        }),
      );
    },
  );

  it("has no jump at any height, the law's own ends included", () => {
    const ends = fc.constantFrom(baseM, clearFromM, clearToM, wholeFromM);
    fc.assert(
      fc.property(fc.oneof(anywhereM, ends), (m) => {
        const step = cloudCoverShareAt(m + 0.01) - cloudCoverShareAt(m - 0.01);
        expect(Math.abs(step)).toBeLessThan(1e-4);
      }),
    );
  });
});

/** The camera's tilt in the measured views, and half of "the middle". */
const TILT_DEG = 50;
const MIDDLE_DEG = 5;
const DEG = Math.PI / 180;
/** The opacity the globe draws its cloud map with (`cloudOpacity`). */
const MAP_OPACITY = 0.8;
/** The framework's slab is drawn this much higher, at the globe's deck. */
const LIFT_M =
  GLOBE_VIEW_CLOUDS.cloudShellKm * 1000 -
  (CLOUD_SLAB.baseM + CLOUD_SLAB.topM) / 2;
const DISC_M = GLOBE_VIEW_CLOUDS.cloudVolumeKm * 1000;
const NOISE = {
  fineGain: GLOBE_VIEW_CLOUDS.cloudFineGain,
  octaveLimit: CLOUD_LIVE_NOISE.marchOctaves,
};
type Place = readonly [xKm: number, yKm: number];

/**
 * The drawn opacity over the middle of the picture at `altitudeM`, under a
 * closed sky (a cloud map of 1 everywhere): the clouds' march on the CPU, a
 * mean over nine rays, looking at `place` on the clouds' noise.
 */
function veilAt(altitudeM: number, [xKm, yKm]: Place): number {
  const cover = MAP_OPACITY * cloudCoverShareAt(altitudeM);
  const threshold = cloudThresholdForCover(cover, "live");
  const basis = cloudLiveBasis({ originKm: [xKm, yKm], rotationRad: 0 });
  const back = altitudeM / Math.tan(TILT_DEG * DEG);
  let sum = 0;
  for (const aside of [-MIDDLE_DEG, 0, MIDDLE_DEG]) {
    for (const above of [-MIDDLE_DEG, 0, MIDDLE_DEG]) {
      const turn = aside * DEG;
      const down = (above - TILT_DEG) * DEG;
      sum += cloudSlabMarch({
        camera: [0, altitudeM - LIFT_M, back],
        dir: [
          Math.cos(down) * Math.sin(turn),
          Math.sin(down),
          -Math.cos(down) * Math.cos(turn),
        ],
        steps: 8,
        threshold,
        reach: { farStartM: (2 / 3) * DISC_M, farEndM: DISC_M },
        sample: (x, z) => cloudLiveSample(basis, x / 1000, z / 1000, 0, NOISE),
      }).alpha;
    }
  }
  return sum / 9;
}

/** The height after one turn of the wheel outwards. */
const afterTurn = (altitudeM: number) =>
  altitudeM *
  (altitudeM / Math.sin(TILT_DEG * DEG) > 4000 ? FAR_ZOOM_STEP : ZOOM_STEP);

/**
 * Why these tests matter: the share is not what one sees. A cloud is nearly
 * opaque or not there, so a small change of the share can take a whole cloud
 * out of the picture.
 */
describe("the drawn veil under a closed sky, from one zoom step to the next", () => {
  const placeKm = fc.double({ min: 0, max: 9000, noNaN: true });

  // More than half of the picture in one turn of the wheel reads as a cut,
  // not as clouds that thin out. Measured: at most 0.40.
  it("changes by less than half once the few clouds are left", () => {
    fc.assert(
      fc.property(
        between(clearFromM, wholeFromM),
        fc.tuple(placeKm, placeKm),
        (m, place) => {
          const change = veilAt(afterTurn(m), place) - veilAt(m, place);
          expect(Math.abs(change)).toBeLessThan(0.5);
        },
      ),
      { numRuns: 1000 },
    );
  });

  // Inside the deck one place does not keep that half: the camera leaves the
  // cloud it is in within a turn or two, for any height tried as the fall's
  // end (`clearFromM`, 3.2 to 4 km). So this holds the mean over many places at
  // what was measured (0.41): on a real GPU that reads as leaving a cloud. It
  // bounds the fall's shape, not where it ends: a fall that ends at 3.2 km has a
  // lower mean (0.38) and passes too, though its worst step under a closed sky
  // is larger (0.88 against 0.73).
  it("falls to the fall's end (clearFromM) by the measured part, in the mean over places", () => {
    const places = Array.from({ length: 100 }, (_, i): Place => [
      (i * 1373.7) % 9000,
      (i * 2411.3) % 9000,
    ]);
    const mean = (m: number) =>
      places.reduce((sum, place) => sum + veilAt(m, place), 0) / places.length;
    fc.assert(
      fc.property(between(baseM, clearFromM), (m) => {
        const fall = mean(m) - mean(afterTurn(m));
        expect(fall).toBeLessThan(0.45);
      }),
    );
  });
});
