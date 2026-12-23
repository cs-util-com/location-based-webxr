/**
 * The painted scheme's light by its weight.
 *
 * WHY THESE TESTS MATTER. The painted ground is drawn for a bright light: at
 * today's exposure it is nearly black, and at the painted exposure an
 * evening is glaring. The weight hands one over to the other, and each part
 * has one wrong way that looks almost right: an exposure mixed per field on
 * top of the offset (counted twice), a density scale mixed linearly (the
 * near ground loses its colour half way), a veil that shifts its colour
 * instead of fading. A value the viewer set must hold at every sun.
 */

import {
  MAP_LOOK,
  OLD_TOWN_LOOK,
} from "gps-plus-slam-app-framework/visualization/atmosphere/map-look";
import { describe, expect, it } from "vitest";

import { NATURAL_LIGHT_COMPENSATION_EV } from "./atmosphere-rig.js";
import {
  DEFAULT_LIGHT_SETTINGS,
  lightDefaultsFor,
  type LightSettings,
} from "./light-settings.js";
import { rigLightOf } from "./look-light.js";
import { paintedLight } from "./painted-light.js";

const PAINTED = lightDefaultsFor("painted");
const NONE: ReadonlySet<keyof LightSettings> = new Set();
const at = (weight: number) => paintedLight(PAINTED, PAINTED, NONE, weight);

describe("paintedLight", () => {
  // WHY: the evening and the night keep the light their bounds were
  // measured with; a rest of the bright look would glare at dusk.
  it("is today's light exactly at weight 0, without a map look", () => {
    expect(at(0)).toEqual({
      settings: DEFAULT_LIGHT_SETTINGS,
      light: rigLightOf(DEFAULT_LIGHT_SETTINGS),
    });
  });

  // WHY: the dialog shows the painted defaults as the day's light; the
  // drawn light must be those values, not a near miss of them.
  it("is the dialog's painted light at weight 1, with the fill and no physical haze", () => {
    expect(at(1)).toEqual({
      settings: PAINTED,
      light: {
        ...rigLightOf(PAINTED),
        mapLook: { weight: 1, densityScale: 0, look: MAP_LOOK },
      },
    });
  });

  // WHY: one exposure path. Today's value plus the weighted offset; a second
  // mix by the weight would give a quarter of the offset at 0.5.
  it("adds the weighted exposure offset to today's compensation once", () => {
    for (const w of [0.25, 0.5, 0.75]) {
      const ev =
        NATURAL_LIGHT_COMPENSATION_EV + w * MAP_LOOK.exposureOffsetEv.neutral;
      expect(at(w).light.exposure.ev).toBeCloseTo(ev, 12);
      expect(at(w).settings.exposureEv).toBe(at(w).light.exposure.ev);
    }
  });

  // WHY: a linear density mix leaves the physical haze on the near ground
  // until weight 1 and reproduces a measured dip in its colour.
  it("takes the density scale with its knee, gone from half the weight on", () => {
    expect(at(0.25).light.mapLook).toEqual({
      weight: 0.25,
      densityScale: 0.5,
      look: MAP_LOOK,
    });
    expect(at(0.5).light.mapLook).toEqual({
      weight: 0.5,
      densityScale: 0,
      look: MAP_LOOK,
    });
    expect(at(0.75).light.mapLook?.densityScale).toBe(0);
  });

  it("fades the veil in at its own colour and moves the haze start linearly", () => {
    const full = at(1).light.veil!;
    const half = at(0.5).light.veil!;
    expect(half.strength).toBeCloseTo(0.5, 12);
    full.colour.forEach((c, i) =>
      expect(half.colour[i]).toBeCloseTo(c / 2, 12),
    );
    expect(half.riseDeg).toBeCloseTo(full.riseDeg, 12);
    expect(at(0.5).light.haze.startRatio).toBeCloseTo((0.66 + 0.55) / 2, 12);
  });

  // WHY: a slider or a link's value that let go at dusk would read as a
  // broken dialog; the rule is the time-of-day blend's.
  it("keeps what the viewer set at every weight", () => {
    const settings = {
      ...PAINTED,
      exposureEv: -2,
      hazeStartRatio: 0.2,
      hazeVeilLightness: 70,
    };
    const touched = new Set<keyof LightSettings>([
      "exposureEv",
      "hazeStartRatio",
      "hazeVeilLightness",
    ]);
    for (const w of [0, 0.4, 1]) {
      const { light } = paintedLight(settings, PAINTED, touched, w);
      expect(light.exposure.ev).toBe(-2);
      expect(light.haze.startRatio).toBe(0.2);
      expect(light.veil?.strength).toBeCloseTo(1, 12);
    }
    const off = { ...PAINTED, hazeVeilLightness: 0 };
    const veilOff = paintedLight(
      off,
      PAINTED,
      new Set(["hazeVeilLightness"] as const),
      1,
    );
    expect(veilOff.light.veil).toBeNull();
  });

  // WHY: while the painted city is still drawn after a switch to another
  // scheme, the dialog already holds that scheme's defaults.
  it("is the painted light whatever scheme's defaults the dialog holds", () => {
    const golden = lightDefaultsFor("golden");
    expect(paintedLight(golden, golden, NONE, 1)).toEqual(at(1));
    expect(paintedLight(golden, golden, NONE, 0)).toEqual(at(0));
  });

  // WHY: the two looks share this one hand-over; a value still read from
  // the other look would tint one look's day with the other's haze or fill,
  // and the evening must be the same for both.
  it("is another map look's own light by day, and today's at weight 0", () => {
    const town = lightDefaultsFor("oldtown");
    const lit = (weight: number) =>
      paintedLight(town, town, NONE, weight, OLD_TOWN_LOOK);
    expect(lit(1)).toEqual({
      settings: town,
      light: {
        ...rigLightOf(town),
        mapLook: { weight: 1, densityScale: 0, look: OLD_TOWN_LOOK },
      },
    });
    expect(lit(0)).toEqual(at(0));
    expect(lit(0.5).settings.exposureEv).toBeCloseTo(
      NATURAL_LIGHT_COMPENSATION_EV +
        OLD_TOWN_LOOK.exposureOffsetEv.neutral / 2,
      12,
    );
  });

  it("refuses a weight outside [0, 1]", () => {
    for (const w of [-0.1, 1.1, Number.NaN]) {
      expect(() => at(w)).toThrow(RangeError);
    }
  });
});
