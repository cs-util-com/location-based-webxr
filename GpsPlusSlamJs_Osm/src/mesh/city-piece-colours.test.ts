import { describe, expect, it } from "vitest";

import type { OsmFeature } from "../model/osm-feature.js";
import { buildCity } from "./city.js";
import { DEFAULT_CITY_COLOUR_SCHEME } from "./colour-scheme.js";
import { enuFrameAt } from "./enu.js";
import { srgbToLinear } from "./srgb.js";

/**
 * WHY THIS FILE MATTERS. Landmarks are mapped as dozens of pieces, and mappers
 * colour most of them. The rest took a random house colour: a dark stone tower
 * with a cream ring, its spire floating above it. 242 buildings in 22 cities.
 */
const ORIGIN = { lat: 47, lng: 8 };
const frame = enuFrameAt(ORIGIN);
const WINDOW = { south: 46.99, west: 7.99, north: 47.01, east: 8.01 };
const HOUSE = { ...DEFAULT_CITY_COLOUR_SCHEME, houseColours: true };

const box = (
  id: number,
  tags: Record<string, string>,
  [x0, y0, x1, y1]: readonly [number, number, number, number],
): OsmFeature => ({
  type: "way",
  id,
  tags,
  geometry: [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
    { x: x0, y: y0 },
  ].map((p) => frame.toLatLng(p)),
});

/** The distinct wall colours of the city these features make. */
function wallColours(
  features: OsmFeature[],
  colours = HOUSE,
  options: Partial<Parameters<typeof buildCity>[2]> = {},
): Set<string> {
  const city = buildCity(
    features,
    { frame },
    {
      window: WINDOW,
      colours,
      ...options,
    },
  );
  const walls = new Set<string>();
  for (const { colors, mesh } of city.buildings) {
    const { normals } = mesh;
    for (let v = 0; v < normals.length / 3; v++) {
      if (Math.abs(normals[3 * v + 1]!) > 0.1) continue;
      walls.add(
        [...colors!.subarray(3 * v, 3 * v + 3)]
          .map((c) => c.toFixed(4))
          .join(","),
      );
    }
  }
  return walls;
}
const only = (...hex: number[]): Set<string> =>
  new Set(
    hex.map((c) =>
      [16, 8, 0]
        .map((shift) => srgbToLinear(((c >> shift) & 0xff) / 255).toFixed(4))
        .join(","),
    ),
  );

const STONE = "#726555";
/** A 40 x 10 outline and four pieces that fill it, with these colours. */
const pieces = (...colours: (string | undefined)[]): OsmFeature[] => [
  box(1, { building: "yes" }, [0, 0, 40, 10]),
  ...colours.map((colour, i) =>
    box(
      10 + i,
      {
        "building:part": "yes",
        height: `${20 + i}`,
        ...(colour === undefined ? {} : { "building:colour": colour }),
      },
      [i * 10, 0, i * 10 + 10, 10],
    ),
  ),
];

describe("a piece without a colour", () => {
  it("takes the colour its coloured sisters agree on", () => {
    expect(wallColours(pieces(STONE, STONE, undefined, undefined))).toEqual(
      only(0x726555),
    );
  });

  it("keeps the house colour where they do not agree, or only one is coloured", () => {
    // Why: one golden spire does not make a golden church, and three colours
    // on three pieces say that the pieces differ.
    for (const mixed of [
      pieces(STONE, undefined, undefined, undefined),
      pieces("#726555", "#605040", "#807060", undefined),
    ]) {
      const walls = wallColours(mixed);
      const [plain] = [...wallColours(pieces(...Array<undefined>(4)))];
      expect(walls.has(plain!)).toBe(true);
    }
  });

  it("takes the colour of the building its own outline stands in", () => {
    // Why: a cathedral's tower is often an outline of its own inside the
    // cathedral's. Its pieces asked that outline, which says nothing.
    const church = [
      box(
        1,
        { building: "cathedral", "building:colour": STONE },
        [0, 0, 40, 10],
      ),
      box(2, { "building:part": "yes", height: "20" }, [0, 0, 30, 10]),
      box(3, { building: "tower" }, [30, 0, 40, 10]),
      box(4, { "building:part": "yes", height: "60" }, [30, 0, 40, 10]),
    ];
    expect(wallColours(church)).toEqual(only(0x726555));
  });

  it("leaves a house without pieces inside a coloured one alone", () => {
    // Why: a kiosk in a station hall is a building of its own.
    const hall = [
      box(1, { building: "yes", "building:colour": STONE }, [0, 0, 40, 40]),
      box(2, { building: "kiosk" }, [10, 10, 14, 14]),
    ];
    expect(wallColours(hall).size).toBe(2);
  });

  it("is the same when another build draws the coloured pieces", () => {
    // Why: a map is built cell by cell; a tower half drawn by its neighbour
    // cell must not change colour at the seam.
    const walls = wallColours(
      pieces(STONE, STONE, undefined, undefined),
      HOUSE,
      {
        skip: (key) => key === "way/10" || key === "way/11",
      },
    );
    expect(walls).toEqual(only(0x726555));
  });

  it("changes nothing for a scheme without house colours", () => {
    const four = pieces(STONE, STONE, undefined, undefined);
    expect(wallColours(four, DEFAULT_CITY_COLOUR_SCHEME).size).toBe(2);
  });
});
