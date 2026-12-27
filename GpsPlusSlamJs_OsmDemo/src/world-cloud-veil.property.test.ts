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
import { uniformIn } from "gps-plus-slam-app-framework/test-utils/uniform-arbitrary";
import { GLOBE_VIEW_CLOUDS } from "gps-plus-slam-globe/view";
import { describe, expect, it } from "vitest";

import { cloudCoverShareAt, WORLD_CLOUD_VEIL } from "./world-cloud-veil.js";

const { fallFromM, baseM, topM, clearFromM, clearToM, wholeFromM } =
  WORLD_CLOUD_VEIL;
/** One turn of the wheel: `MapControls` moves the camera by this factor. */
const ZOOM_STEP = 1 / 0.95;
/** And beyond 4 km from the place, where the trial doubles the zoom speed. */
const FAR_ZOOM_STEP = ZOOM_STEP ** 2;
/** 1 m to 100 000 km, as often near the ground as far out. */
const anywhereM = uniformIn(0, 8).map((power) => 10 ** power);
const between = (from: number, to: number) =>
  uniformIn(0, 1).map((t) => from * (to / from) ** t);
const ROUNDING = 1e-9;

describe("the clouds' cover share at any height", () => {
  it("stays between 0 and 1", () => {
    fc.assert(
      fc.property(anywhereM, (m) => {
        const share = cloudCoverShareAt(m);
        expect(share).toBeGreaterThanOrEqual(0);
        expect(share).toBeLessThanOrEqual(1);
      }),
    );
  });

  it("only falls up to the deck and only rises above it", () => {
    fc.assert(
      fc.property(between(1, topM), between(1, topM), (a, b) => {
        expect(cloudCoverShareAt(Math.max(a, b))).toBeLessThanOrEqual(
          cloudCoverShareAt(Math.min(a, b)) + ROUNDING,
        );
      }),
    );
    fc.assert(
      fc.property(between(baseM, 1e8), between(baseM, 1e8), (a, b) => {
        expect(cloudCoverShareAt(Math.max(a, b))).toBeGreaterThanOrEqual(
          cloudCoverShareAt(Math.min(a, b)) - ROUNDING,
        );
      }),
    );
  });

  // Below the deck a view down shows no cloud, so its fall is not bounded:
  // from there on every change is in full view. The few clouds come back over
  // 400 m, two or three turns of the wheel, so a step there is larger.
  it.each([
    { name: "near", factor: ZOOM_STEP, back: 0.13, above: 0.06 },
    { name: "far", factor: FAR_ZOOM_STEP, back: 0.2, above: 0.11 },
  ])(
    "changes little from one zoom step to the next ($name)",
    ({ factor, back, above }) => {
      const change = (m: number) =>
        Math.abs(cloudCoverShareAt(m * factor) - cloudCoverShareAt(m));
      fc.assert(
        fc.property(between(baseM, clearFromM), (m) => {
          expect(change(m)).toBeLessThan(back);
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
    const ends = fc.constantFrom(
      fallFromM,
      baseM,
      topM,
      clearFromM,
      clearToM,
      wholeFromM,
    );
    fc.assert(
      fc.property(fc.oneof(anywhereM, ends), (m) => {
        const step = cloudCoverShareAt(m + 0.01) - cloudCoverShareAt(m - 0.01);
        expect(Math.abs(step)).toBeLessThan(1e-3);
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
function veilAt(
  altitudeM: number,
  [xKm, yKm]: Place,
  tiltDeg = TILT_DEG,
): number {
  const cover = MAP_OPACITY * cloudCoverShareAt(altitudeM);
  const threshold = cloudThresholdForCover(cover, "live");
  const basis = cloudLiveBasis({ originKm: [xKm, yKm], rotationRad: 0 });
  const back = altitudeM / Math.tan(tiltDeg * DEG);
  let sum = 0;
  for (const aside of [-MIDDLE_DEG, 0, MIDDLE_DEG]) {
    for (const above of [-MIDDLE_DEG, 0, MIDDLE_DEG]) {
      const turn = aside * DEG;
      const down = (above - tiltDeg) * DEG;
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
  const placeKm = uniformIn(0, 9000);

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

  // A camera at rest inside the deck may be in one of its clouds, and the
  // picture is then one plain colour. At a whole cover that was so at 3 of 4
  // places, at the low share still at 1 of 5.
  it("shows the place from inside the deck, at any place and tilt", () => {
    fc.assert(
      fc.property(
        // The deck itself, and the way up to it.
        fc.oneof(between(baseM, topM), between(1000, topM)),
        fc.tuple(placeKm, placeKm),
        uniformIn(20, 85),
        (m, place, tiltDeg) => {
          expect(veilAt(m, place, tiltDeg)).toBeLessThan(0.05);
        },
      ),
      { numRuns: 1000 },
    );
  });
});
