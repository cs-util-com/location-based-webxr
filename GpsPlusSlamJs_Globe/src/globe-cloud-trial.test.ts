/**
 * The trial looks of the volume clouds.
 *
 * Why this file matters: the trials change the clouds' light, so a wrong
 * bound shows as clouds brighter than a white surface or as black holes, and
 * a switch that is on by mistake changes the look every page has.
 */
import { describe, expect, it } from "vitest";

import {
  CLOUD_ICE,
  CLOUD_TRIAL_LIGHT,
  CLOUD_TRIAL_OFF,
  CLOUD_TRIAL_TALL,
  cloudScatterLight,
  cloudSunSideLight,
  cloudTallRiseM,
  cloudTrialFromNames,
  cloudTrialShapesShell,
  requireCloudTrial,
} from "./globe-cloud-trial.js";

describe("the trials' switches", () => {
  // WHY: a link without the key, or with a typing error, must draw today's clouds.
  it("are off without a name and for names they do not know", () => {
    for (const names of [null, "", "live", "sun,side", "1"]) {
      expect(cloudTrialFromNames(names)).toEqual(CLOUD_TRIAL_OFF);
    }
    expect(cloudTrialFromNames("ice,SunSide")).toEqual({
      sunSide: 1,
      scatter: 0,
      tall: 0,
      ice: 1,
    });
  });

  // WHY: only the light trials keep the slab out; the ice must leave it alone.
  it("count as shaping the shell for all but the ice", () => {
    expect(cloudTrialShapesShell(cloudTrialFromNames("ice"))).toBe(false);
    expect(cloudTrialShapesShell(cloudTrialFromNames("sunside"))).toBe(true);
    expect(cloudTrialShapesShell(cloudTrialFromNames("scatter"))).toBe(true);
  });

  // WHY: a NaN in a uniform draws black clouds with no error anywhere.
  it("refuse a share that is not in 0..1", () => {
    for (const bad of [Number.NaN, -0.1, 1.1]) {
      expect(() =>
        requireCloudTrial({ ...CLOUD_TRIAL_OFF, scatter: bad }),
      ).toThrow(RangeError);
    }
  });
});

describe("the light toward the sun", () => {
  // WHY: a cloud in the open must look as today, and a shaded one never black.
  it("is whole in the open, falls with the cloud in the way and keeps a floor", () => {
    expect(cloudSunSideLight(0)).toBe(1);
    expect(cloudSunSideLight(2)).toBeLessThan(cloudSunSideLight(1));
    expect(cloudSunSideLight(1e6)).toBe(CLOUD_TRIAL_LIGHT.shadedFloor);
    expect(() => cloudSunSideLight(-1)).toThrow(RangeError);
  });
});

describe("the light scattered many times", () => {
  // WHY: this slow fade is the whole idea; an exponential would be as dark
  // inside as today's underside.
  it("fades slowly: at a depth of 20 a sixth or more of the open light is left", () => {
    const open = cloudScatterLight(0, 0);
    const deep = cloudScatterLight(20, 0);
    expect(deep).toBeLessThan(open);
    expect(deep / open).toBeGreaterThan(1 / 6);
  });

  // WHY: a cloud sending out more than it gets reads as a lamp at dusk.
  it("sends no more than a white surface away from the sun's glow", () => {
    for (let c = -1; c <= 0.5; c += 0.1) {
      expect(cloudScatterLight(0, c)).toBeLessThanOrEqual(1.2);
    }
  });

  // WHY: crowns lighter than hollows is what gives a white area its form.
  it("is weaker in a hollow and stronger toward the sun", () => {
    expect(cloudScatterLight(1, 0, 1)).toBeLessThan(cloudScatterLight(1, 0, 0));
    expect(cloudScatterLight(0, 1)).toBeGreaterThan(cloudScatterLight(0, -1));
    expect(() => cloudScatterLight(1, 2)).toThrow(RangeError);
  });
});

describe("the heaps", () => {
  // WHY: a rise under the threshold would put cloud where the map has none,
  // and one that rises evenly to the middle is the flat sheet the trial replaces.
  it("add nothing where no cloud is, rise soon behind the rim and end round", () => {
    expect(cloudTallRiseM(-0.2, 1)).toBe(0);
    expect(cloudTallRiseM(0, 1)).toBe(0);
    const full = cloudTallRiseM(CLOUD_TRIAL_TALL.fullExcess, 1);
    expect(full).toBe(CLOUD_TRIAL_TALL.riseKm * 1000);
    expect(cloudTallRiseM(CLOUD_TRIAL_TALL.fullExcess / 6, 1)).toBeGreaterThan(
      0.4 * full,
    );
    expect(cloudTallRiseM(9, 1)).toBe(full);
    expect(cloudTallRiseM(0.2, 0)).toBeLessThan(cloudTallRiseM(0.2, 1));
  });
});

describe("the ice streaks", () => {
  // WHY: the lattice's offset wraps every 1,024 cells; a period that does not
  // divide it would tear the sheet where the offset wraps.
  it("repeat in whole parts of the lattice", () => {
    expect(1024 % CLOUD_ICE.tileCells).toBe(0);
    expect(1024 % CLOUD_ICE.wideCells).toBe(0);
  });
});
