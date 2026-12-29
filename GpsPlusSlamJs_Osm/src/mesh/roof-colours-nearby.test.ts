import { describe, expect, it } from "vitest";

import type { OsmFeature } from "../model/osm-feature.js";
import { buildCity } from "./city.js";
import { DEFAULT_CITY_COLOUR_SCHEME } from "./colour-scheme.js";
import { enuFrameAt } from "./enu.js";
import { roofKindOf, ROOF_KIND_TONES } from "./roof-colours-nearby.js";
import { srgbToLinear } from "./srgb.js";

/**
 * WHY THIS FILE MATTERS. Every invented sloped roof was clay, so London and
 * Hamburg, whose mapped roofs are grey, got red ones. The mapped roofs nearby
 * say which it is; where they are too few, nothing may change.
 */
const ORIGIN = { lat: 51.5, lng: -0.1 };
const frame = enuFrameAt(ORIGIN);
const WINDOW = { south: 51.4, west: -0.2, north: 51.6, east: 0 };
const HOUSE = { ...DEFAULT_CITY_COLOUR_SCHEME, houseColours: true };

const box = (
  id: number,
  tags: Record<string, string>,
  x: number,
  y: number,
): OsmFeature => ({
  type: "way",
  id,
  tags: { building: "yes", ...tags },
  geometry: [
    { x, y },
    { x: x + 12, y },
    { x: x + 12, y: y + 9 },
    { x, y: y + 9 },
    { x, y },
  ].map((p) => frame.toLatLng(p)),
});

const mapped = (
  count: number,
  tags: Record<string, string>,
  x = 0,
  firstId = 100,
): OsmFeature[] =>
  Array.from({ length: count }, (_, i) =>
    box(firstId + i, { "roof:shape": "gabled", ...tags }, x + i * 20, 60),
  );
/** Ten houses the map says nothing about: enough to meet every tone. */
const untagged = Array.from({ length: 10 }, (_, i) =>
  box(1 + i, {}, i * 20, 0),
);

const linear = (hex: number): string =>
  [16, 8, 0]
    .map((s) => srgbToLinear(((hex >> s) & 0xff) / 255).toFixed(4))
    .join(",");

/** The distinct colours of a city's untagged houses' roofs. */
function inventedRoofColours(
  around: OsmFeature[],
  colours = HOUSE,
  houses = untagged,
): Set<string> {
  const all = [...houses, ...around];
  const hidden = new Set(around.map((f) => `${f.type}/${f.id}`));
  const city = buildCity(
    all,
    { frame },
    {
      window: WINDOW,
      colours,
      skip: (key) => hidden.has(key),
    },
  );
  expect(city.volumes).toHaveLength(houses.length);
  const walls = new Set(HOUSE.walls.map(linear));
  const found = new Set<string>();
  for (const { colors } of city.buildings) {
    for (let v = 0; v < colors!.length; v += 3) {
      found.add(
        [...colors!.subarray(v, v + 3)].map((c) => c.toFixed(4)).join(),
      );
    }
  }
  return new Set([...found].filter((c) => !walls.has(c)));
}
const tones = (list: readonly number[]): Set<string> =>
  new Set(list.map(linear));
const isWithin = (found: Set<string>, list: readonly number[]): boolean =>
  found.size > 0 && [...found].every((c) => tones(list).has(c));

describe("an invented roof's colour", () => {
  it("follows the mapped roofs nearby, and neighbours still differ", () => {
    const grey = inventedRoofColours(mapped(5, { "roof:colour": "grey" }));
    expect(isWithin(grey, ROOF_KIND_TONES.grey)).toBe(true);
    expect(grey.size).toBeGreaterThan(1);
    const slate = inventedRoofColours(mapped(5, { "roof:material": "slate" }));
    expect(isWithin(slate, ROOF_KIND_TONES.slate)).toBe(true);
  });

  it("goes by the most frequent kind, not by the nearest roof", () => {
    const mixed = [
      ...mapped(3, { "roof:colour": "grey" }),
      ...mapped(4, { "roof:colour": "red" }, 60, 200),
    ];
    expect(isWithin(inventedRoofColours(mixed), ROOF_KIND_TONES.clay)).toBe(
      true,
    );
  });

  it("stays as it was where too few are mapped", () => {
    const none = inventedRoofColours([]);
    expect(inventedRoofColours(mapped(4, { "roof:colour": "grey" }))).toEqual(
      none,
    );
    expect(isWithin(none, HOUSE.pitchedRoofs)).toBe(true);
  });

  it("looks further out when the roofs nearby are too few", () => {
    const at = (x: number) =>
      inventedRoofColours(mapped(5, { "roof:colour": "grey" }, x));
    expect(isWithin(at(450), ROOF_KIND_TONES.grey)).toBe(true);
    expect(isWithin(at(900), HOUSE.pitchedRoofs)).toBe(true);
  });

  it("does not ask flat roofs, vaults, or copper", () => {
    // Why: a flat roof is grey among red ones too, and green copper lies on
    // churches: it says nothing about the houses beside them.
    const kinds: Record<string, string>[] = [
      { "roof:colour": "grey", "roof:shape": "flat" },
      { "roof:colour": "grey", "roof:shape": "round" },
      { "roof:material": "copper" },
    ];
    // Ten sloped roofs without a colour keep the town's roofs sloped.
    const sloped = mapped(10, {}, 0, 300);
    for (const tags of kinds) {
      const found = inventedRoofColours([...mapped(9, tags), ...sloped]);
      expect(isWithin(found, HOUSE.pitchedRoofs), JSON.stringify(tags)).toBe(
        true,
      );
    }
  });

  it("leaves a house's own mapped colour alone", () => {
    const own = [box(1, { "roof:colour": "red" }, 0, 0)];
    const found = inventedRoofColours(
      mapped(5, { "roof:colour": "grey" }),
      HOUSE,
      own,
    );
    expect(isWithin(found, [0xa3574a])).toBe(true);
  });

  it("changes nothing for a scheme that reads colours as written", () => {
    const found = inventedRoofColours(
      mapped(9, { "roof:colour": "grey" }),
      DEFAULT_CITY_COLOUR_SCHEME,
    );
    expect(isWithin(found, HOUSE.pitchedRoofs)).toBe(true);
  });
});

describe("roofKindOf", () => {
  it("tells clay, slate and grey apart, and nothing else", () => {
    const kind = (tags: Record<string, string>) => roofKindOf(tags);
    expect(kind({ "roof:material": "roof_tiles" })).toBe("clay");
    expect(kind({ "roof:colour": "brown" })).toBe("clay");
    expect(kind({ "roof:colour": "darkgrey" })).toBe("slate");
    expect(kind({ "roof:material": "zinc" })).toBe("grey");
    // The colour before the material, as on the roof itself.
    expect(kind({ "roof:colour": "red", "roof:material": "slate" })).toBe(
      "clay",
    );
    expect(kind({ "roof:material": "grass" })).toBeUndefined();
    expect(kind({ "roof:material": "stone" })).toBeUndefined();
    expect(kind({ "roof:colour": "blue" })).toBeUndefined();
    expect(kind({})).toBeUndefined();
  });

  it("reads its own tones as their kind", () => {
    for (const [kind, list] of Object.entries(ROOF_KIND_TONES)) {
      for (const tone of list) {
        const colour = `#${tone.toString(16).padStart(6, "0")}`;
        expect(roofKindOf({ "roof:colour": colour })).toBe(kind);
      }
    }
  });
});
