import { describe, expect, it } from "vitest";
import fc from "fast-check";

import { enuFrameAt } from "./enu.js";
import { buildCityGroundTint } from "./city.js";
import { rgbToLab } from "./cielab.js";
import {
  DEFAULT_CITY_COLOUR_SCHEME,
  PAINTED_CITY_PALETTE,
} from "./colour-scheme.js";
import { dryGroundLook, dryNeutral, drynessOfWindow } from "./dry-ground.js";

const greenness = (rgb: number): number => -rgbToLab(rgb).a;
const windowAt = (lat: number, lng: number) => ({
  south: lat - 0.01,
  north: lat + 0.01,
  west: lng - 0.01,
  east: lng + 0.01,
});
const DESERT = dryGroundLook(PAINTED_CITY_PALETTE, 1);

describe("dryGroundLook", () => {
  it("leaves the look of a damp place alone", () => {
    // WHY: most cities are not dry, and their ground must not move by a bit.
    expect(dryGroundLook(PAINTED_CITY_PALETTE, 0)).toBe(PAINTED_CITY_PALETTE);
  });

  it("turns open green land in a desert into sand and straw", () => {
    // WHY: a lawn from the kerb to the horizon is what gives a desert city away.
    const { landUse, ground, meadowTones } = DESERT;
    for (const rgb of [
      ground,
      landUse.get("meadow")!,
      landUse.get("scrub")!,
      ...meadowTones,
    ]) {
      expect(greenness(rgb)).toBeLessThan(2);
    }
  });

  it("keeps watered ground green: parks, mapped grass, pitches", () => {
    // WHY: a golf course in a desert is green, and the map says it is there.
    for (const cls of ["park", "grass", "pitch"] as const) {
      const before = greenness(PAINTED_CITY_PALETTE.landUse.get(cls)!);
      expect(greenness(DESERT.landUse.get(cls)!)).toBeGreaterThan(before * 0.6);
    }
  });

  it("does not touch what is not green", () => {
    // WHY: town, sand and water are right as they are, and a muted scheme's
    // grey ground is no lawn.
    for (const cls of ["town", "water", "clay", "parking"] as const) {
      expect(DESERT.landUse.get(cls)).toBe(
        PAINTED_CITY_PALETTE.landUse.get(cls),
      );
    }
    const grey = DEFAULT_CITY_COLOUR_SCHEME.ground;
    expect(greenness(dryNeutral(grey, 1))).toBeCloseTo(greenness(grey), 0);
  });

  it("keeps the lightness and dries evenly for any colour", () => {
    // WHY: an evening look must stay an evening look, and a border between two
    // climates must not show as a step.
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 0xffffff }),
        fc.double({ min: 0, max: 0.99, noNaN: true }),
        (rgb, dryness) => {
          const [a, b] = [
            dryNeutral(rgb, dryness),
            dryNeutral(rgb, dryness + 0.01),
          ];
          expect(Math.abs(rgbToLab(a).l - rgbToLab(rgb).l)).toBeLessThan(11);
          // IN LAB, where the eye's steps are even: near black one step of
          // the eye is many of the screen's.
          const [p, q] = [rgbToLab(a), rgbToLab(b)];
          expect(Math.hypot(p.l - q.l, p.a - q.a, p.b - q.b)).toBeLessThan(4);
        },
      ),
    );
  });

  it("refuses a dryness that is none", () => {
    // WHY: a wrong number would give a colour that is merely odd.
    for (const wrong of [-0.1, 1.1, NaN]) {
      expect(() => dryGroundLook(PAINTED_CITY_PALETTE, wrong)).toThrow(
        RangeError,
      );
    }
  });
});

describe("a city's painted ground", () => {
  it("is dried by where it lies, and says by how much", () => {
    // WHY: the page mixes the ground between two looks itself and has to dry
    // it by the same amount.
    const paint = (lat: number, lng: number) =>
      buildCityGroundTint(
        [],
        { frame: enuFrameAt({ lat, lng }) },
        {
          window: windowAt(lat, lng),
          colours: { ...DEFAULT_CITY_COLOUR_SCHEME, ...PAINTED_CITY_PALETTE },
        },
      );
    const [vegas, cologne] = [paint(36.17, -115.14), paint(50.94, 6.96)];
    expect(vegas.dryness).toBe(drynessOfWindow(windowAt(36.17, -115.14)));
    expect(vegas.palette[0]).toBe(DESERT.ground);
    expect("dryness" in cologne).toBe(false);
    expect(cologne.palette[0]).toBe(PAINTED_CITY_PALETTE.ground);
  });
});
