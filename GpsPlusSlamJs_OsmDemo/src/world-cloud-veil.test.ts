import { CLOUD_SLAB } from "gps-plus-slam-app-framework/visualization/atmosphere/cloud-slab";
import { GLOBE_VIEW_CLOUDS } from "gps-plus-slam-globe/view";
import { describe, expect, it } from "vitest";

import { cloudCoverShareAt, WORLD_CLOUD_VEIL } from "./world-cloud-veil.js";

const { baseM, clearFromM, clearToM, wholeFromM, lowShare } = WORLD_CLOUD_VEIL;

describe("cloudCoverShareAt", () => {
  // Why this test matters: the clouds over a street are the sky's look. A law
  // that starts below the deck would clear them for someone standing under it.
  it("leaves the clouds alone up to the deck's underside", () => {
    for (const altitudeM of [-400, 0, 2, 900, 2000, baseM]) {
      expect(cloudCoverShareAt(altitudeM), `${altitudeM} m`).toBe(1);
    }
  });

  // Why this test matters: the numbers are heights over the sea, and the deck
  // belongs to the globe package. If it moves its deck, the law would clear
  // the clouds at the wrong height and nothing else would fail.
  it("begins at the underside of the deck the globe draws", () => {
    const halfM = (CLOUD_SLAB.topM - CLOUD_SLAB.baseM) / 2;
    expect(baseM).toBe(GLOBE_VIEW_CLOUDS.cloudShellKm * 1000 - halfM);
  });

  // Why this test matters: this is the veil itself. Seen at 50 degrees, a
  // camera 4.7 to 9 km from its place looks through the deck from 3.6 to
  // 6.9 km up, and even a closed sky must leave the place readable there: at a
  // share of 0.2 the closed deck hides a hundredth of the middle of the
  // picture from 3.9 km in the clouds' march on the CPU (up to 0.4 of its
  // contrast at most places on a GPU), at 0.3 half of it.
  it("leaves few clouds where the camera looks down through the deck", () => {
    for (const distanceM of [4700, 5000, 6500, 7800]) {
      const altitudeM = distanceM * Math.sin((50 * Math.PI) / 180);
      const share = cloudCoverShareAt(altitudeM);
      expect(share, `${distanceM} m away`).toBeCloseTo(lowShare, 2);
    }
    expect(lowShare).toBeLessThanOrEqual(0.2);
    expect(cloudCoverShareAt(6900)).toBeLessThan(0.25);
  });

  // Why this test matters: from far out the clouds are the globe's look, and
  // the shell from orbit has no thinning of its own to meet.
  it("gives the whole clouds back from the far end on", () => {
    for (const altitudeM of [wholeFromM, 25_000, 400_000, 4e7, Infinity]) {
      expect(cloudCoverShareAt(altitudeM), `${altitudeM} m`).toBe(1);
    }
  });

  // Why this test matters: an unknown height must not write NaN into the
  // clouds' cover, where a shader draws anything from it.
  it("changes nothing at an unknown height", () => {
    expect(cloudCoverShareAt(Number.NaN)).toBe(1);
  });

  // Why this test matters: the law eases between neighbouring heights by the
  // logarithm of their ratio. Two that are equal or swapped give a jump or a
  // share that runs backwards, and a retuned number is how that would happen.
  it("has its heights in order", () => {
    expect(baseM).toBeLessThan(clearFromM);
    expect(clearFromM).toBeLessThan(clearToM);
    expect(clearToM).toBeLessThan(wholeFromM);
  });
});
