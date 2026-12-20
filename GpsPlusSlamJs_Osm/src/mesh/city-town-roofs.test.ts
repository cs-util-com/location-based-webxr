import { describe, expect, it } from "vitest";

import { parseOverpassJson } from "../model/overpass-parser.js";
import { buildCity } from "./city.js";
import {
  DEFAULT_CITY_COLOUR_SCHEME,
  type CityColourScheme,
} from "./colour-scheme.js";
import { enuFrameAt } from "./enu.js";
import { srgbToLinear } from "./srgb.js";

/**
 * WHY THESE TESTS MATTER. A look with clay on every flat roof is right in an
 * old town and wrong among towers. Which of the two a town is, is
 * the roof rules' answer (`roofscape-rules.ts`), and it must reach the paint:
 * through every build option, for a part as for an outline, and only for a
 * scheme that asks.
 */
const CENTRE = { lat: 48.2, lng: 16.37 };
const WINDOW = { south: 48.19, west: 16.36, north: 48.21, east: 16.38 };
const CLAY = 0x804020;
const STONE = 0xc0b8a8;
const HILL_CLAY = 0x905030;

/** A row of square houses 20 m apart, each with the same tags. */
function row(
  count: number,
  tags: Record<string, string>,
  dLat = 0,
  firstId = 1,
): { elements: unknown[] } {
  const elements: unknown[] = [];
  for (let i = 0; i < count; i++) {
    const w = 16.37 + i * 0.00027;
    const s = 48.2 + dLat;
    elements.push({
      type: "way",
      id: firstId + i,
      tags: { building: "yes", ...tags },
      geometry: [
        [s, w],
        [s, w + 0.00013],
        [s + 0.00009, w + 0.00013],
        [s + 0.00009, w],
        [s, w],
      ].map(([lat, lon]) => ({ lat, lon })),
    });
  }
  return { elements };
}

const scheme = (over: Partial<CityColourScheme> = {}): CityColourScheme => ({
  ...DEFAULT_CITY_COLOUR_SCHEME,
  walls: [0x111111],
  pitchedRoofs: [HILL_CLAY],
  flatRoofs: [CLAY],
  flatTownRoofs: [STONE],
  ...over,
});

/** Which of the scheme's roof tones the building chunks hold. */
function roofsOf(
  json: { elements: unknown[] },
  colours: CityColourScheme,
  options: { inventedRoofs?: boolean } = {},
): number[] {
  const city = buildCity(
    parseOverpassJson(json).features,
    { frame: enuFrameAt(CENTRE) },
    { window: WINDOW, colours, ...options },
  );
  expect(city.volumes.length).toBeGreaterThan(0);
  return [CLAY, STONE, HILL_CLAY].filter((tone) => {
    const want = [16, 8, 0].map((s) =>
      srgbToLinear(((tone >> s) & 0xff) / 255),
    );
    return city.buildings.some((chunk) => {
      const c = chunk.colors ?? new Float32Array(0);
      for (let i = 0; i < c.length; i += 3) {
        if (want.every((v, k) => Math.abs((c[i + k] ?? -1) - v) < 1e-6)) {
          return true;
        }
      }
      return false;
    });
  });
}

const tall = { height: "30" };
const flatTag = { height: "8", "roof:shape": "flat" };
// One flat roof among gabled ones: the old town's flat piece.
const gabled = { height: "14", "roof:shape": "gabled" };

describe("roofs follow the town", () => {
  it("draws the flat town's tones among tall buildings and none of the clay", () => {
    expect(roofsOf(row(12, tall), scheme())).toEqual([STONE]);
  });

  it("draws them where most tagged roofs are flat", () => {
    expect(roofsOf(row(12, flatTag), scheme())).toEqual([STONE]);
  });

  it("keeps a flat roof red among pitched roofs, however tall the houses are", () => {
    const town = row(12, gabled);
    const lone = row(1, { height: "14", "roof:shape": "flat" }, 0.0003, 100);
    expect(
      roofsOf({ elements: [...town.elements, ...lone.elements] }, scheme()),
    ).toEqual([CLAY, HILL_CLAY]);
  });

  it("draws the few gabled roofs of a flat town in its tones too", () => {
    const town = row(12, flatTag);
    const lone = row(2, gabled, 0.0003, 100);
    expect(
      roofsOf({ elements: [...town.elements, ...lone.elements] }, scheme()),
    ).toEqual([STONE]);
  });

  it("keeps the ordinary list where the data says nothing", () => {
    expect(roofsOf(row(2, { height: "30" }), scheme())).toEqual([CLAY]);
  });

  it("asks the same rule with the invented roofs switched off", () => {
    expect(roofsOf(row(12, tall), scheme(), { inventedRoofs: false })).toEqual([
      STONE,
    ]);
  });

  it("changes nothing for a scheme without the list", () => {
    expect(roofsOf(row(12, tall), scheme({ flatTownRoofs: [] }))).toEqual([
      CLAY,
    ]);
  });

  it("answers a part like an outline", () => {
    const town = row(12, tall);
    const part = row(1, { height: "40" }, 0, 200).elements.map((e) => ({
      ...(e as object),
      tags: { "building:part": "yes", height: "40" },
    }));
    expect(
      roofsOf({ elements: [...town.elements, ...part] }, scheme()),
    ).toEqual([STONE]);
  });
});
