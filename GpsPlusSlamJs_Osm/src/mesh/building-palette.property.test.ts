import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  DEFAULT_PALETTE_COLOURS,
  FLAT_ROOF_TONES,
  PITCHED_ROOF_TONES,
  WALL_TONES,
  allPaletteColours,
  seededBuildingColours,
  softenTagged,
} from "./building-palette.js";
import { rgbToLab } from "./cielab.js";

const chroma = (rgb: number): number => {
  const c = [(rgb >> 16) & 0xff, (rgb >> 8) & 0xff, rgb & 0xff];
  return Math.max(...c) - Math.min(...c);
};

/**
 * WHY (DEC-R4-5): the affordance heat ramp runs 80 to 216 levels of chroma
 * and must stay the loudest thing on screen, so every palette tone stays
 * below 80; the loudest, the first clay, is 58, the figure the sidecar
 * states. And for ANY key and tags without colours, the colours come from
 * the palette's own lists, deterministically.
 */
describe("building palette (properties)", () => {
  it("keeps every tone below the heat ramp's chroma floor, the loudest at 58", () => {
    const all = allPaletteColours();
    for (const rgb of all) expect(chroma(rgb)).toBeLessThan(80);
    expect(Math.max(...all.map(chroma))).toBe(58);
  });

  it("draws from the palette's lists for any key, the same for the same key", () => {
    fc.assert(
      fc.property(
        fc.string(),
        fc.boolean(),
        fc.dictionary(
          fc.constantFrom("building", "building:material", "height", "name"),
          fc.string(),
        ),
        (key, pitched, tags) => {
          const a = seededBuildingColours(tags, undefined, key, pitched);
          expect(WALL_TONES).toContain(a.wall);
          expect(pitched ? PITCHED_ROOF_TONES : FLAT_ROOF_TONES).toContain(
            a.roof,
          );
          expect(seededBuildingColours(tags, undefined, key, pitched)).toEqual(
            a,
          );
        },
      ),
      { numRuns: 500 },
    );
  });

  /**
   * WHY (M7 review NIT 6): a house's wall and roof tones must be picked
   * independently, or some wall tones would always come with some roofs and
   * a street would read as a few repeated pairs. FNV-1a alone, salted only at
   * the end of the string, kept the two picks correlated over sequential ids
   * (chi-square 140-230 here, against 74.7). Measured over 2000 sequential
   * ids, from three id ranges of each OSM type: the 6 x 7 wall-by-roof cells
   * (pitched) and the 6 x 4 cells (flat) stay below the chi-square
   * critical value at p = 0.001 against uniform cells (41 and 23 degrees of
   * freedom: 74.7 and 49.7). A fixed grid, not random ids: a random draw
   * would fail one run in a thousand by construction. Measured with the
   * finaliser 2026-11-08: at most 59.2 (pitched) and 29.8 (flat).
   */
  it("picks wall and roof independently over sequential ids (chi-square)", () => {
    const cases = ["way/", "node/", "relation/"].flatMap((prefix) =>
      [1, 1000, 123456].map((start) => ({ prefix, start })),
    );
    for (const { prefix, start } of cases) {
      for (const [pitched, roofs, bound] of [
        [true, PITCHED_ROOF_TONES, 74.7],
        [false, FLAT_ROOF_TONES, 49.7],
      ] as const) {
        const cells = new Map<string, number>();
        const n = 2000;
        for (let i = start; i < start + n; i++) {
          const c = seededBuildingColours({}, undefined, prefix + i, pitched);
          const cell = `${WALL_TONES.indexOf(c.wall)},${roofs.indexOf(c.roof)}`;
          cells.set(cell, (cells.get(cell) ?? 0) + 1);
        }
        const k = WALL_TONES.length * roofs.length;
        const e = n / k;
        let chi = 0;
        for (let w = 0; w < WALL_TONES.length; w++) {
          for (let r = 0; r < roofs.length; r++) {
            chi += ((cells.get(`${w},${r}`) ?? 0) - e) ** 2 / e;
          }
        }
        expect(chi, `${prefix}${start} pitched=${pitched}`).toBeLessThan(bound);
      }
    }
  });

  it("gives a part its outline's colours when it passes the outline's key", () => {
    fc.assert(
      fc.property(fc.string(), fc.boolean(), (key, pitched) => {
        const outline = seededBuildingColours({}, undefined, key, pitched);
        const part = seededBuildingColours(
          { "building:part": "yes" },
          { building: "church" },
          key,
          pitched,
        );
        expect(part).toEqual(outline);
      }),
    );
  });
});

/**
 * WHY (city look exploration 2026-11-15, direction B): the lightness jitter
 * must stay inside the scheme's stated range, or a scheme's value ladder
 * would blur into its neighbours; and it must be a pure function of the
 * building's key, or a building would flicker between rebuilds and two
 * devices would draw it differently. The half an L* unit of slack is the
 * rounding to 8-bit channels (one channel step is at most about 0.4 L*).
 */
describe("wall lightness jitter (properties)", () => {
  it("stays within plus or minus wallJitterL of the picked tone, stable per key", () => {
    fc.assert(
      fc.property(
        fc.string(),
        fc.integer({ min: 0, max: 0xffffff }),
        // Up to the scheme's cap (MAX_WALL_JITTER_L, 20).
        fc.double({ min: 0, max: 20, noNaN: true }),
        fc.double({ min: 0, max: 300, noNaN: true }),
        (key, tone, jitter, heightM) => {
          const colours = {
            ...DEFAULT_PALETTE_COLOURS,
            walls: [tone],
            towerWalls: [tone],
            towerFromM: 40,
            wallJitterL: jitter,
          };
          const a = seededBuildingColours(
            {},
            undefined,
            key,
            false,
            colours,
            heightM,
          );
          const d = rgbToLab(a.wall).l - rgbToLab(tone).l;
          expect(Math.abs(d)).toBeLessThanOrEqual(jitter + 0.5);
          expect(
            seededBuildingColours({}, undefined, key, false, colours, heightM),
          ).toEqual(a);
        },
      ),
      { numRuns: 1000 },
    );
  });

  it("changes nothing at a jitter of 0, byte for byte", () => {
    fc.assert(
      fc.property(
        fc.string(),
        fc.integer({ min: 0, max: 0xffffff }),
        (key, tone) => {
          const colours = {
            ...DEFAULT_PALETTE_COLOURS,
            walls: [tone],
            wallJitterL: 0,
          };
          expect(
            seededBuildingColours({}, undefined, key, false, colours).wall,
          ).toBe(tone);
        },
      ),
    );
  });
});

/**
 * WHY THIS BLOCK MATTERS: mappers write any colour there is, and the softening
 * moves it in CIE L*a*b*, where a light, strong colour may have no sRGB value.
 * Cutting such a colour off per channel turns its hue, so a blue house would
 * come out violet. With the palette's own lists the turn stays too small to
 * see; a list of hand-picked tones does not show that.
 */
describe("softened colour tags (properties)", () => {
  const toneArb = fc.integer({ min: 0, max: 0xffffff });
  const strengthArb = fc.double({ min: 0, max: 1, noNaN: true });
  const listArb = fc.oneof(
    fc.constantFrom(WALL_TONES, PITCHED_ROOF_TONES, FLAT_ROOF_TONES),
    fc.array(toneArb, { minLength: 1, maxLength: 4 }),
  );
  // Cyan toward clay at strength 1 is the worst: 6.4 in Lab, 9 degrees.
  const HUE_DRIFT = 8;
  // Rounding to 8 bits per channel moves a dark colour by up to this in Lab.
  const ROUNDING = 2;
  const chromaOf = (rgb: number): number => {
    const { a, b } = rgbToLab(rgb);
    return Math.hypot(a, b);
  };
  const meanOf = (list: readonly number[], of: (rgb: number) => number) =>
    list.reduce((sum, rgb) => sum + of(rgb), 0) / list.length;

  it("returns the tone itself at strength 0", () => {
    fc.assert(
      fc.property(toneArb, listArb, (tone, list) => {
        expect(softenTagged(tone, list, 0)).toBe(tone);
        expect(softenTagged(tone, list, NaN)).toBe(tone);
      }),
    );
  });

  it("keeps the hue of any colour toward the palette's lists", () => {
    const lists = fc.constantFrom(
      WALL_TONES,
      PITCHED_ROOF_TONES,
      FLAT_ROOF_TONES,
    );
    fc.assert(
      fc.property(toneArb, lists, strengthArb, (tone, list, strength) => {
        const from = rgbToLab(tone);
        const to = rgbToLab(softenTagged(tone, list, strength));
        const c = Math.hypot(from.a, from.b);
        fc.pre(c > 10);
        // How far the result stands beside the tone's own hue line, in Lab.
        const beside = Math.abs(from.a * to.b - from.b * to.a) / c;
        expect(beside).toBeLessThan(HUE_DRIFT);
        expect(from.a * to.a + from.b * to.b).toBeGreaterThan(-ROUNDING * c);
      }),
      { numRuns: 2000 },
    );
  });

  it("comes no further from the list's lightness, and no more colourful, as the strength rises", () => {
    fc.assert(
      fc.property(
        toneArb,
        listArb,
        strengthArb,
        strengthArb,
        (tone, list, s1, s2) => {
          const weak = softenTagged(tone, list, Math.min(s1, s2));
          const strong = softenTagged(tone, list, Math.max(s1, s2));
          const l = meanOf(list, (rgb) => rgbToLab(rgb).l);
          const off = (rgb: number) => Math.abs(rgbToLab(rgb).l - l);
          expect(off(strong)).toBeLessThan(off(weak) + ROUNDING);
          expect(chromaOf(strong)).toBeLessThan(chromaOf(weak) + ROUNDING);
        },
      ),
      { numRuns: 2000 },
    );
  });
});
