import { describe, expect, it } from "vitest";

import { loadSite } from "../test-utils/load-fixtures.js";
import { parseOverpassJson } from "../model/overpass-parser.js";
import { metresPerDegreeAt } from "../spatial/metres-per-degree.js";
import type { OsmFeature } from "../model/osm-feature.js";
import { buildCity } from "./city.js";
import { DEFAULT_CITY_COLOUR_SCHEME } from "./colour-scheme.js";
import { enuFrameAt } from "./enu.js";
import {
  buildGroundTint,
  DEFAULT_FIELD_BOUNDARY_RGB,
  DEFAULT_FIELD_TONES_RGB,
  DEFAULT_GROUND_RGB,
  DEFAULT_GROUND_TINT_TEXEL_M,
  DEFAULT_LAND_USE_RGB,
  DEFAULT_MEADOW_TONES_RGB,
  GROUND_CLASS_NAMES,
  GROUND_SHORE_BASE,
  GROUND_CLASS_TIERS,
  GROUND_TINT_PALETTE_LENGTH,
  groundClassOf,
  groundTintPlan,
  MAX_GROUND_TINT_SIDE,
  paintOrder,
  polygonAreaM2,
  type GroundTint,
  type GroundTintEntry,
} from "./ground-tint.js";

describe("groundClassOf", () => {
  // WHY: the table is O2's, the chosen look; each row is a decision (water
  // above its land, a hard pitch is a court, a building never paints).
  it.each([
    [{ landuse: "residential" }, "residential"],
    [{ landuse: "retail" }, "commercial"],
    [{ leisure: "park" }, "park"],
    [{ leisure: "garden" }, "park"],
    [{ natural: "water" }, "water"],
    [{ water: "river" }, "water"],
    [{ landuse: "reservoir", natural: "water" }, "water"],
    [{ landuse: "forest" }, "wood"],
    [{ leisure: "pitch" }, "pitch"],
    [{ leisure: "pitch", surface: "tartan" }, "clay"],
    [{ leisure: "pitch", surface: "clay", sport: "tennis" }, "clay"],
    [{ leisure: "pitch", surface: "artificial_turf" }, "pitch"],
    [{ leisure: "pitch", surface: "asphalt" }, "court"],
    [{ leisure: "pitch", surface: "dirt", sport: "soccer" }, "sand"],
    [{ leisure: "pitch", sport: "soccer" }, "pitch"],
    [{ leisure: "pitch", sport: "basketball" }, "court"],
    [{ leisure: "pitch", sport: "soccer;basketball" }, "pitch"],
    [{ leisure: "pitch", sport: "basketball;multi" }, "court"],
    [{ leisure: "pitch", sport: "tennis", surface: "grass" }, "pitch"],
    [{ leisure: "track", sport: "running" }, "clay"],
    [{ leisure: "track", sport: "running", surface: "asphalt" }, "court"],
    [{ leisure: "track", sport: "cycling" }, "court"],
    [{ amenity: "parking" }, "parking"],
    [{ highway: "pedestrian", area: "yes" }, "square"],
    [{ man_made: "pier" }, "square"],
  ])("%o paints %s", (tags, cls) => {
    expect(groundClassOf(tags)).toBe(cls);
  });

  it.each([
    [{ building: "yes", landuse: "residential" }],
    [{ highway: "pedestrian" }],
    [{ landuse: "constructor" }],
    [{ landuse: "toString" }],
    [{}],
  ])("%o paints nothing", (tags) => {
    expect(groundClassOf(tags)).toBeUndefined();
  });

  // WHY: tags come from external data; anything that is not an object must
  // paint nothing rather than throw in a worker.
  it.each([null, undefined, "park", 3])("tolerates %s", (tags) => {
    expect(groundClassOf(tags)).toBeUndefined();
  });

  it("keeps `building=no` areas", () => {
    expect(groundClassOf({ building: "no", leisure: "park" })).toBe("park");
  });
});

describe("tables", () => {
  // WHY: every class has a tier and a default colour; a missing entry would
  // paint in tier 0 or throw at build time.
  it("covers every class", () => {
    for (const cls of GROUND_CLASS_NAMES) {
      expect(GROUND_CLASS_TIERS.has(cls)).toBe(true);
      expect(DEFAULT_LAND_USE_RGB.has(cls)).toBe(true);
    }
    expect(GROUND_CLASS_NAMES.length).toBeLessThan(255);
  });

  // WHY: the heat ramp stays the loudest colour; the default land use must
  // stay muted (chroma = max minus min channel).
  it("keeps every default class colour muted", () => {
    for (const rgb of DEFAULT_LAND_USE_RGB.values()) {
      const c = [16, 8, 0].map((s) => (rgb >> s) & 0xff);
      expect(Math.max(...c) - Math.min(...c)).toBeLessThan(45);
    }
  });
});

describe("paintOrder", () => {
  const sq = (s: number) => [
    [
      { x: 0, y: 0, z: 0 },
      { x: s, y: 0, z: 0 },
      { x: s, y: s, z: 0 },
      { x: 0, y: s, z: 0 },
    ],
  ];
  const e = (key: string, cls: GroundTintEntry["cls"], s: number) => ({
    key,
    cls,
    areaM2: s * s,
    polygons: [sq(s)],
  });

  // WHY: a park inside a residential district must show; a pitch inside a
  // park must show; a small park inside a large one must show.
  it("paints tier ascending, then larger first, then by key", () => {
    const order = paintOrder([
      e("way/3", "pitch", 5),
      e("way/1", "park", 50),
      e("way/2", "residential", 500),
      e("way/5", "park", 10),
      e("way/4", "park", 10),
    ]).map((x) => x.key);
    expect(order).toEqual(["way/2", "way/1", "way/4", "way/5", "way/3"]);
  });
});

describe("polygonAreaM2", () => {
  it("subtracts holes", () => {
    const ring = (a: number, b: number) => [
      { x: a, y: a, z: 0 },
      { x: b, y: a, z: 0 },
      { x: b, y: b, z: 0 },
      { x: a, y: b, z: 0 },
    ];
    expect(polygonAreaM2([ring(0, 10), ring(2, 4)])).toBeCloseTo(96, 9);
    expect(polygonAreaM2([])).toBe(0);
  });
});

describe("groundTintPlan", () => {
  // WHY: the texture is capped so every WebGL2 phone takes it; a large
  // window grows the texel instead of the texture.
  it("caps a side at MAX_GROUND_TINT_SIDE", () => {
    const plan = groundTintPlan(
      { minX: 0, minY: 0, maxX: 5000, maxY: 1000 },
      1,
    );
    expect(plan.width).toBe(MAX_GROUND_TINT_SIDE);
    expect(plan.texelM).toBeCloseTo(5000 / MAX_GROUND_TINT_SIDE, 9);
    expect(plan.height).toBe(Math.ceil(1000 / plan.texelM));
  });

  it("keeps the asked texel for a small window", () => {
    expect(
      groundTintPlan({ minX: 0, minY: 0, maxX: 300, maxY: 200 }, 1),
    ).toEqual({ width: 300, height: 200, texelM: 1 });
  });

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])(
    "refuses texel %s",
    (t) => {
      expect(() =>
        groundTintPlan({ minX: 0, minY: 0, maxX: 1, maxY: 1 }, t),
      ).toThrow(RangeError);
    },
  );

  it("refuses an empty window", () => {
    expect(() =>
      groundTintPlan({ minX: 0, minY: 0, maxX: 0, maxY: 1 }, 1),
    ).toThrow(RangeError);
  });
});

/** A closed way around an ENU-metre box near the frame's origin. */
const centre = { lat: 47.0, lng: 8.0 };
const frame = enuFrameAt(centre);
const PER_DEGREE = metresPerDegreeAt(47);
const M_LAT = 1 / PER_DEGREE.north;
const M_LNG = 1 / PER_DEGREE.east;
function wayBox(
  id: number,
  tags: Record<string, string>,
  [x0, y0, x1, y1]: [number, number, number, number],
): OsmFeature {
  const p = (x: number, y: number) => ({
    lat: centre.lat + y * M_LAT,
    lng: centre.lng + x * M_LNG,
  });
  const ring = [p(x0, y0), p(x1, y0), p(x1, y1), p(x0, y1), p(x0, y0)];
  return {
    type: "way",
    id,
    tags,
    nodes: ring.map((_, i) => id * 10 + (i % 4)),
    geometry: ring,
  } as unknown as OsmFeature;
}
const window = {
  south: centre.lat - 100 * M_LAT,
  west: centre.lng - 100 * M_LNG,
  north: centre.lat + 100 * M_LAT,
  east: centre.lng + 100 * M_LNG,
};
const options = {
  frame,
  window,
  ground: DEFAULT_GROUND_RGB,
  landUse: DEFAULT_LAND_USE_RGB,
  fieldTones: DEFAULT_FIELD_TONES_RGB,
  meadowTones: DEFAULT_MEADOW_TONES_RGB,
  fieldBoundary: DEFAULT_FIELD_BOUNDARY_RGB,
};

describe("buildGroundTint", () => {
  // WHY: the raster is what the renderer shows; a park drawn in the wrong
  // place, a hole filled, or the south edge flipped would all ship as a
  // plausible-looking but wrong ground.
  it("paints a park over a district, south at row 0", () => {
    const tint = buildGroundTint(
      [
        wayBox(1, { landuse: "residential" }, [-100, -100, 100, 100]),
        wayBox(2, { leisure: "park" }, [-50, -90, 50, -10]),
      ],
      options,
    );
    expect(tint.width * tint.texelM).toBeCloseTo(200, 0);
    const park = GROUND_CLASS_NAMES.indexOf("park") + 1;
    const res = GROUND_CLASS_NAMES.indexOf("residential") + 1;
    const at = (x: number, y: number) =>
      tint.classes[
        Math.floor((y - tint.originY) / tint.texelM) * tint.width +
          Math.floor((x - tint.originX) / tint.texelM)
      ];
    expect(at(0, -50)).toBe(park);
    expect(at(0, 50)).toBe(res);
    expect(tint.shares.park).toBeCloseTo((100 * 80) / (200 * 200), 1);
    expect(tint.palette[0]).toBe(DEFAULT_GROUND_RGB);
    expect(tint.palette[park]).toBe(DEFAULT_LAND_USE_RGB.get("park"));
    expect(tint.skipped).toBe(0);
  });

  it("counts an unclosed land-use line as skipped", () => {
    const open = wayBox(
      3,
      { landuse: "meadow" },
      [0, 0, 20, 20],
    ) as unknown as {
      geometry: unknown[];
      nodes: number[];
    };
    open.geometry = open.geometry.slice(0, 3);
    open.nodes = [1, 2, 3];
    const tint = buildGroundTint([open as unknown as OsmFeature], options);
    expect(tint.skipped).toBe(1);
    expect(tint.classes.every((v) => v === 0)).toBe(true);
  });

  it("refuses a land-use map missing a class", () => {
    const landUse = new Map(DEFAULT_LAND_USE_RGB);
    landUse.delete("wood");
    expect(() => buildGroundTint([], { ...options, landUse })).toThrow(
      RangeError,
    );
  });
});

describe("fixtures (O2's measured coverage)", () => {
  // WHY: O2 measured how much of each lab window its rules paint; the port
  // must paint at least as much, or a rule was lost on the way. The floors
  // are O2's figures; a drop below them is a regression, not noise.
  it.each([
    ["lucerne-meggen", 0.749],
    ["lucerne-reuss", 0.907],
  ])("%s paints at least %f of its window", (name, floor) => {
    const site = loadSite(name);
    const features = parseOverpassJson(site.payload).features;
    const tint = buildGroundTint(features, {
      ...options,
      frame: enuFrameAt(site.centre),
      window: site.bbox,
    });
    const painted = Object.values(tint.shares).reduce((a, b) => a + b, 0);
    expect(painted).toBeGreaterThanOrEqual(floor);
  });
});

describe("buildCity's ground tint", () => {
  const site = loadSite("lucerne-meggen");
  const features = parseOverpassJson(site.payload).features;
  const ground = { frame: enuFrameAt(site.centre) };

  // WHY: the Globe and the Tour Editor build without asking; they must not
  // pay for a raster they never draw (the editor has no tint).
  it("builds none unless asked", () => {
    const city = buildCity(features, ground, { window: site.bbox });
    expect(city.groundTint).toBeUndefined();
  });

  // WHY: the tint paints in the scheme's colours (schemes plan 4.3): the
  // neutral ground, every class colour, the parcel and meadow tones and the
  // field boundary come from the scheme, in the layout the raster's bytes
  // index, so a scheme switch repaints the ground with the city.
  it("paints in the scheme's ground, land-use and parcel colours", () => {
    const landUse = new Map(
      [...DEFAULT_LAND_USE_RGB.keys()].map((k, i) => [k, 0x010101 * (i + 1)]),
    );
    const fieldTones = Array.from({ length: 10 }, (_, i) => 0x200000 + i);
    const meadowTones = [0x300001, 0x300002, 0x300003, 0x300004];
    const city = buildCity(features, ground, {
      window: site.bbox,
      groundTint: true,
      colours: {
        ...DEFAULT_CITY_COLOUR_SCHEME,
        ground: 0x123456,
        landUse,
        fieldTones,
        meadowTones,
        fieldBoundary: 0x400000,
      },
    });
    const tint = city.groundTint;
    expect(tint?.palette).toEqual([
      0x123456,
      ...GROUND_CLASS_NAMES.map((cls) => landUse.get(cls)),
      ...fieldTones,
      ...meadowTones,
      0x400000,
      0x400000,
    ]);
    expect(tint?.palette).toHaveLength(GROUND_TINT_PALETTE_LENGTH);
    expect(tint?.texelM).toBe(DEFAULT_GROUND_TINT_TEXEL_M);
  });

  // Why this test matters: a consumer that ships the plain class tint (a
  // deployed look that must not change yet) switches the parcels off through
  // the city, so `parcels` has to reach the tint: off paints exactly the
  // plain raster, with no parcel, meadow tone or boundary byte, while the
  // default still paints them.
  it("passes parcels through to the tint, on by default", () => {
    const fields = [
      wayBox(1, { landuse: "farmland" }, [-95, -95, 95, 5]),
      wayBox(2, { landuse: "meadow" }, [-60, 30, 60, 90]),
    ];
    const plainBytes = GROUND_CLASS_NAMES.length + 1;
    const cityGroundAt = { frame: enuFrameAt(centre) };
    const off = buildCity(fields, cityGroundAt, {
      window,
      groundTint: true,
      parcels: false,
    }).groundTint;
    expect(off?.classes).toEqual(
      buildGroundTint(fields, { ...options, parcels: false }).classes,
    );
    expect([...(off?.classes ?? [])].every((v) => v < plainBytes)).toBe(true);
    const on = buildCity(fields, cityGroundAt, {
      window,
      groundTint: true,
    }).groundTint;
    expect([...(on?.classes ?? [])].some((v) => v >= plainBytes)).toBe(true);
  });
});

describe("buildGroundTint with looks", () => {
  // WHY: a time-of-day renderer keeps ONE class raster (it does not depend
  // on the look) and indexes a palette per look, so each look's palette must
  // be exactly the one a fixed build of that look carries, in the same
  // order, and look 0's must be `palette`.
  const moved = new Map(
    [...DEFAULT_LAND_USE_RGB].map(([cls, rgb]) => [cls, rgb ^ 0x0a0b0c]),
  );
  const features = [
    wayBox(1, { landuse: "residential" }, [-100, -100, 100, 100]),
    wayBox(2, { leisure: "park" }, [-50, -90, 50, -10]),
  ];
  const looks = [options, { ...options, ground: 0x223344, landUse: moved }];

  it("gives one palette per look, each its fixed build's, over one raster", () => {
    const tint = buildGroundTint(features, { ...options, looks });
    expect(tint.lookPalettes).toHaveLength(2);
    expect(tint.lookPalettes![0]).toEqual(tint.palette);
    const fixed = buildGroundTint(features, {
      ...options,
      ground: 0x223344,
      landUse: moved,
    });
    expect(tint.lookPalettes![1]).toEqual(fixed.palette);
    expect([...tint.classes]).toEqual([...fixed.classes]);
  });

  it("has no look palettes without looks", () => {
    expect("lookPalettes" in buildGroundTint(features, options)).toBe(false);
  });

  it("refuses a look missing a class", () => {
    const landUse = new Map(DEFAULT_LAND_USE_RGB);
    landUse.delete("park");
    expect(() =>
      buildGroundTint(features, {
        ...options,
        looks: [looks[0]!, { ...options, ground: 0, landUse }],
      }),
    ).toThrow(RangeError);
  });
});

describe("buildGroundTint at the sea", () => {
  const at = (tint: GroundTint, x: number, y: number) => {
    const col = Math.floor((x - tint.originX) / tint.texelM);
    const row = Math.floor((y - tint.originY) / tint.texelM);
    const value = tint.classes[row * tint.width + col] as number;
    return value === 0 ? undefined : GROUND_CLASS_NAMES[value - 1];
  };
  /** A coast from west to east along y = 0: the sea in the south. */
  const shore: OsmFeature = {
    type: "way",
    id: 90,
    tags: { natural: "coastline" },
    geometry: [-300, 300].map((x) => enuFrameAt(centre).toLatLng({ x, y: 0 })),
  };

  // Why this test matters: the map has no area for the open sea, so it was
  // green land up to the quay.
  it("paints the sea beside the coast as water, and no land", () => {
    const tint = buildGroundTint([shore], options);
    expect(at(tint, 0, -50)).toBe("water");
    expect(at(tint, 0, 50)).toBeUndefined();
    expect(tint.shares.water).toBeCloseTo(0.5, 1);
  });

  // Why this test matters: where the map names the ground, it knows better: a
  // pier stands over the sea and a beach reaches below the coast line, while a
  // town's district often runs out into the harbour.
  it("keeps a pier and a beach over the sea, and no district", () => {
    const tint = buildGroundTint(
      [
        wayBox(1, { man_made: "pier" }, [-90, -90, -60, 10]),
        wayBox(2, { natural: "beach" }, [-30, -30, 0, 10]),
        wayBox(3, { landuse: "industrial" }, [30, -90, 90, 60]),
        shore,
      ],
      options,
    );
    expect(at(tint, -75, -50)).toBe("square");
    expect(at(tint, -15, -20)).toBe("sand");
    expect(at(tint, 60, -50)).toBe("water");
    expect(at(tint, 60, 30)).toBe("industrial");
  });

  // Why this test matters: a river in a tunnel was painted over the street it
  // runs under, a deep car park over the park on its roof.
  it("paints nothing that lies below the ground", () => {
    const tint = buildGroundTint(
      [
        wayBox(1, { natural: "water", tunnel: "yes" }, [-90, 10, -50, 90]),
        wayBox(2, { amenity: "parking", layer: "-2" }, [-40, 10, 0, 90]),
        wayBox(3, { natural: "water", layer: "-1" }, [10, 10, 90, 90]),
      ],
      options,
    );
    expect(at(tint, -70, 50)).toBeUndefined();
    expect(at(tint, -20, 50)).toBeUndefined();
    expect(at(tint, 50, 50)).toBe("water");
  });

  // Why this test matters: `layer` is a drawing order. A quay under a bridge and a
  // lawn beside a ramp carry `-1` under the open sky, and lost their paint for it.
  it("paints an open area with a negative layer, and no car park below", () => {
    const paintOf = (tags: Record<string, string>) =>
      at(buildGroundTint([wayBox(1, tags, [-90, -90, 90, 90])], options), 0, 0);
    const square = { highway: "pedestrian", area: "yes", layer: "-1" };
    const deck = { amenity: "parking" };
    expect(paintOf(square)).toBe("square");
    expect(paintOf({ landuse: "grass", layer: "-1" })).toBe("grass");
    // BAYS ALONG A STREET are as open as a lot.
    for (const parking of ["surface", "street_side", "lane"]) {
      expect(paintOf({ ...deck, parking, layer: "-1" }), parking).toBe(
        "parking",
      );
    }
    for (const below of [
      { ...square, level: "-1" },
      { ...square, tunnel: "yes" },
      { ...square, location: "underground" },
      // MOST CAR PARKS WITH A LAYER are garages, and some say so without one.
      { ...deck, layer: "-1" },
      { ...deck, parking: "underground" },
    ]) {
      expect(paintOf(below), JSON.stringify(below)).toBeUndefined();
    }
  });
});

describe("buildGroundTint with a shore", () => {
  const water = GROUND_CLASS_NAMES.indexOf("water") + 1;
  const features = [
    wayBox(1, { leisure: "park" }, [-90, -90, 90, 90]),
    wayBox(2, { natural: "water" }, [-40, -40, 40, 40]),
  ];
  const plain = buildGroundTint(features, options);
  const marked = buildGroundTint(features, { ...options, shore: true });
  const neighbours = (i: number): number[] =>
    [-1, 0, 1].flatMap((r) =>
      [-1, 0, 1].map((c) => plain.classes[i + r * plain.width + c]!),
    );

  // Why this test matters: near the camera the exact water has the edge, and
  // each texel of blue paint that touches land blurs past it.
  it("marks the water's outermost texels with the land beside them", () => {
    const park = GROUND_CLASS_NAMES.indexOf("park") + 1;
    const isShore = (value: number, i: number) =>
      value === water && neighbours(i).some((n) => n !== water);
    const expected = plain.classes.map((value, i) =>
      isShore(value, i) ? GROUND_SHORE_BASE + park : value,
    );
    expect(marked.classes).toEqual(expected);
    expect(expected.filter((value) => value > water + 99).length).toBe(
      4 * (Math.round(80 / plain.texelM) - 1),
    );
    expect(marked.hasShore).toBe(true);
  });

  // Why this test matters: where land juts into the water, one texel touches it
  // at a corner only, and the filtered paint shows a blue dot there.
  it("marks a texel that touches land across a corner alone", () => {
    const bay = [
      ...features,
      wayBox(3, { natural: "water" }, [30, -80, 80, 0]),
    ];
    const water3 = buildGroundTint(bay, options);
    const { classes, width } = buildGroundTint(bay, {
      ...options,
      shore: true,
    });
    const isWater = (i: number) => water3.classes[i] === water;
    const alone = [...classes.keys()].filter(
      (i) =>
        isWater(i) &&
        [i - 1, i + 1, i - width, i + width].every(isWater) &&
        ![i - width - 1, i - width + 1, i + width - 1, i + width + 1].every(
          isWater,
        ),
    );
    expect(alone.length).toBeGreaterThan(0);
    for (const i of alone) {
      expect(classes[i]).toBeGreaterThanOrEqual(GROUND_SHORE_BASE);
    }
  });

  // Why this test matters: the mark is a way to draw, the ground is water.
  it("still counts them as water", () => {
    expect(marked.shares).toEqual(plain.shares);
  });

  // Why this test matters: the look without the new water has to stay as it is.
  it("marks nothing unless asked", () => {
    expect(plain.hasShore).toBeUndefined();
    expect(Math.max(...plain.classes)).toBeLessThan(GROUND_SHORE_BASE);
  });
});

describe("buildGroundTint with parcels", () => {
  const FIELD = GROUND_CLASS_NAMES.indexOf("farmland") + 1;
  const MEADOW = GROUND_CLASS_NAMES.indexOf("meadow") + 1;
  const TONES = GROUND_CLASS_NAMES.length + 1;
  const isFieldTone = (v: number) => v >= TONES && v < TONES + 10;
  const isMeadowTone = (v: number) => v >= TONES + 10 && v < TONES + 14;
  const FIELD_EDGE = TONES + 14;
  const MEADOW_EDGE = TONES + 15;
  const byteAt = (tint: GroundTint, x: number, y: number): number =>
    tint.classes[
      Math.floor((y - tint.originY) / tint.texelM) * tint.width +
        Math.floor((x - tint.originX) / tint.texelM)
    ] as number;
  const features = [
    wayBox(1, { landuse: "farmland" }, [-95, -95, 95, 5]),
    wayBox(2, { landuse: "meadow" }, [-60, 30, 60, 90]),
  ];

  // Why this test matters: with parcels on (the default), a field must show
  // its parcel tones and boundaries and never its flat class colour, and a
  // meadow one tone over its whole interior; the shares must still count
  // every parcel, tone and boundary texel to its class, or the coverage
  // floors and the city stats would drop the moment the parcels came on.
  it("tones a field by parcel and a meadow as one, counting both to their class", () => {
    const tint = buildGroundTint(features, options);
    const values = new Set(tint.classes);
    expect(values.has(FIELD)).toBe(false);
    expect(values.has(MEADOW)).toBe(false);
    expect([...values].some(isFieldTone)).toBe(true);
    expect(values.has(FIELD_EDGE)).toBe(true);
    expect(values.has(MEADOW_EDGE)).toBe(true);
    const meadowTones = new Set(
      [...tint.classes].filter((v) => isMeadowTone(v)),
    );
    expect(meadowTones.size).toBe(1);
    expect(byteAt(tint, 0, 60)).toBe([...meadowTones][0]);
    // 190 x 100 and 120 x 60 of a 200 x 200 window, plus the outer half
    // of the outline (half a texel around each ring).
    expect(tint.shares.farmland).toBeGreaterThan((190 * 100) / 40_000 - 0.005);
    expect(tint.shares.farmland).toBeLessThan((190 * 100) / 40_000 + 0.02);
    expect(tint.shares.meadow).toBeGreaterThan((120 * 60) / 40_000 - 0.005);
    expect(tint.shares.meadow).toBeLessThan((120 * 60) / 40_000 + 0.02);
    expect(tint.palette).toHaveLength(GROUND_TINT_PALETTE_LENGTH);
    expect(tint.palette[FIELD_EDGE]).toBe(DEFAULT_FIELD_BOUNDARY_RGB);
    expect(tint.palette[MEADOW_EDGE]).toBe(DEFAULT_FIELD_BOUNDARY_RGB);
    expect(tint.palette.slice(TONES, TONES + 10)).toEqual(
      DEFAULT_FIELD_TONES_RGB,
    );
    expect(tint.palette.slice(TONES + 10, TONES + 14)).toEqual(
      DEFAULT_MEADOW_TONES_RGB,
    );
  });

  // Why this test matters: the field outline is drawn on the ring itself, so
  // the texels along each side are boundary, and the texels just inside are
  // the field's tones; an outline drawn off the ring would leave a strip of
  // flat ground between neighbouring fields.
  it("outlines the field on its ring", () => {
    const tint = buildGroundTint(features, options);
    for (const x of [-80, -30, 20, 70]) {
      expect(byteAt(tint, x, -95)).toBe(FIELD_EDGE);
      expect(byteAt(tint, x, 5)).toBe(FIELD_EDGE);
    }
    expect(byteAt(tint, -95, -50)).toBe(FIELD_EDGE);
    expect(byteAt(tint, 95, -50)).toBe(FIELD_EDGE);
    expect(byteAt(tint, -60, 60)).toBe(MEADOW_EDGE);
  });

  // Why this test matters: the switch-off must give back exactly the class
  // raster, so a caller that turns parcels off sees no change at all; and a
  // site with no fields or meadows must not change by a byte with them on.
  it("paints the plain class raster with parcels off", () => {
    const off = buildGroundTint(features, { ...options, parcels: false });
    expect(new Set(off.classes)).toEqual(new Set([0, FIELD, MEADOW]));
    expect(byteAt(off, 0, -50)).toBe(FIELD);
    expect(byteAt(off, 0, 60)).toBe(MEADOW);
    const plain = [
      wayBox(1, { landuse: "residential" }, [-100, -100, 100, 100]),
      wayBox(2, { leisure: "park" }, [-50, -90, 50, -10]),
    ];
    expect(buildGroundTint(plain, options).classes).toEqual(
      buildGroundTint(plain, { ...options, parcels: false }).classes,
    );
  });

  // Why this test matters: a field with a hole (a farmyard cut out of a
  // multipolygon) must leave the hole unpainted and outline it, or the
  // parcels would run through the farm buildings.
  it("leaves a hole unpainted and outlines it", () => {
    const p = (x: number, y: number) => ({
      lat: centre.lat + y * M_LAT,
      lng: centre.lng + x * M_LNG,
    });
    const square = (x0: number, y0: number, x1: number, y1: number) => [
      p(x0, y0),
      p(x1, y0),
      p(x1, y1),
      p(x0, y1),
      p(x0, y0),
    ];
    const field = {
      type: "relation",
      id: 9,
      tags: { type: "multipolygon", landuse: "farmland" },
      members: [
        {
          type: "way",
          ref: 1,
          role: "outer",
          geometry: square(-90, -90, 90, 90),
        },
        {
          type: "way",
          ref: 2,
          role: "inner",
          geometry: square(-20, -20, 20, 20),
        },
      ],
    } as unknown as OsmFeature;
    const tint = buildGroundTint([field], options);
    expect(byteAt(tint, 0, 0)).toBe(0);
    expect(byteAt(tint, 0, -20)).toBe(FIELD_EDGE);
    expect(byteAt(tint, 20, 0)).toBe(FIELD_EDGE);
    expect(
      isFieldTone(byteAt(tint, 0, -30)) || byteAt(tint, 0, -30) === FIELD_EDGE,
    ).toBe(true);
  });

  // Why this test matters: each look keeps its own parcel colours over the
  // one raster, so a look's palette must carry its own tones, not look 0's.
  it("gives each look its own parcel tones", () => {
    const other = {
      ...options,
      fieldTones: DEFAULT_FIELD_TONES_RGB.map((t) => t ^ 0x010203),
      meadowTones: DEFAULT_MEADOW_TONES_RGB.map((t) => t ^ 0x030201),
      fieldBoundary: 0x101010,
    };
    const tint = buildGroundTint(features, {
      ...options,
      looks: [options, other],
    });
    expect(tint.lookPalettes![1]).toEqual(
      buildGroundTint(features, other).palette,
    );
    expect(tint.lookPalettes![1]![FIELD_EDGE]).toBe(0x101010);
  });

  // Why this test matters: every look shares one raster with ten field
  // tones, so a look with another count would index the wrong colours.
  it("refuses a look with the wrong tone count", () => {
    expect(() =>
      buildGroundTint(features, {
        ...options,
        fieldTones: DEFAULT_FIELD_TONES_RGB.slice(1),
      }),
    ).toThrow(RangeError);
    expect(() =>
      buildGroundTint(features, {
        ...options,
        meadowTones: [...DEFAULT_MEADOW_TONES_RGB, 0],
      }),
    ).toThrow(RangeError);
  });
});

describe("buildGroundTint with built-up ground", () => {
  const RES = GROUND_CLASS_NAMES.indexOf("residential") + 1;
  const MEADOW = GROUND_CLASS_NAMES.indexOf("meadow") + 1;
  const half = 400;
  const wide = {
    ...options,
    parcels: false,
    window: {
      south: centre.lat - half * M_LAT,
      west: centre.lng - half * M_LNG,
      north: centre.lat + half * M_LAT,
      east: centre.lng + half * M_LNG,
    },
  };
  const at = (tint: GroundTint, x: number, y: number): number =>
    tint.classes[
      Math.floor((y - tint.originY) / tint.texelM) * tint.width +
        Math.floor((x - tint.originX) / tint.texelM)
    ] ?? -1;
  // A quarter in the west (houses of 20 m every 40 m: a quarter covered), one
  // lone farmhouse in the east, and nothing mapped as land use but a green.
  const quarter: OsmFeature[] = [];
  for (let x = -380; x < -100; x += 40) {
    for (let y = -380; y < 380; y += 40) {
      quarter.push(
        wayBox(1000 + quarter.length, { building: "yes" }, [
          x,
          y,
          x + 20,
          y + 20,
        ]),
      );
    }
  }
  const features = [
    ...quarter,
    wayBox(1, { building: "farm" }, [240, 0, 260, 20]),
    wayBox(2, { landuse: "meadow" }, [-260, -30, -230, 0]),
  ];

  // Why this test matters: where a map has no land use, the painted scheme's
  // neutral is a meadow green, and a city block drawn in it looks like a
  // lawn. Houses standing close together say it is a town; a lone farm in
  // open country does not, and mapped land use always wins.
  it("paints unmapped ground between close houses as homes", () => {
    const tint = buildGroundTint(features, { ...wide, builtUpGround: true });
    expect(at(tint, -230, 10)).toBe(RES);
    expect(at(tint, -310, -190)).toBe(RES);
    expect(at(tint, -245, -15)).toBe(MEADOW);
    expect(at(tint, 250, -10)).toBe(0);
    expect(at(tint, 250, 10)).toBe(0);
    expect(at(tint, 100, 300)).toBe(0);
    // The town ends where its houses do: within half the rule's window.
    expect(at(tint, -30, 0)).toBe(0);
  });

  // Why this test matters: between the closed blocks of a city the ground is
  // paved, whatever district the map names; a garden suburb is not, and a
  // meadow in the middle of the town is the map's word against a guess.
  it("paves the ground between closed blocks, also in a mapped district", () => {
    const TOWN = GROUND_CLASS_NAMES.indexOf("town") + 1;
    // Houses of `side` metres every 40 m, over the quarter in the west.
    const housesOf = (side: number) =>
      quarter.map((_, i) => {
        const x = -380 + 40 * Math.floor(i / 19);
        const y = -380 + 40 * (i % 19);
        const corners = [x, y, x + side, y + side] as const;
        return wayBox(1000 + i, { building: "yes" }, [...corners]);
      });
    const closed = housesOf(28);
    const suburb = housesOf(16);
    const areas = [
      wayBox(2, { landuse: "meadow" }, [-260, -30, -230, 0]),
      wayBox(3, { landuse: "residential" }, [-390, -390, 390, 390]),
    ];
    const asked = { ...wide, builtUpGround: true, denseTown: true };
    const dense = buildGroundTint([...closed, ...areas], asked);
    expect(at(dense, -230, 15)).toBe(TOWN);
    expect(at(dense, -245, -15)).toBe(MEADOW);
    expect(at(dense, 250, 10)).toBe(RES);
    // A sixth covered is a suburb: it stays as mapped, or as homes.
    const gardens = buildGroundTint([...suburb, ...areas], asked);
    expect(at(gardens, -230, 15)).toBe(RES);
    expect(at(buildGroundTint(suburb, asked), -230, 15)).toBe(RES);
    const unasked = { ...wide, builtUpGround: true };
    const off = buildGroundTint([...closed, ...areas], unasked);
    expect(new Set(off.classes)).toEqual(new Set([0, RES, MEADOW]));
  });

  // Why this test matters: a running track is often mapped as one closed line
  // without `area=yes`. Filled, it would put the lawn inside it under red.
  it("paints a track mapped as a line as a band, not as its loop", () => {
    const CLAY = GROUND_CLASS_NAMES.indexOf("clay") + 1;
    const track = (tags: Record<string, string>) =>
      buildGroundTint(
        [
          wayBox(
            1,
            { leisure: "track", sport: "running", ...tags },
            [-50, -30, 50, 30],
          ),
        ],
        wide,
      );
    const line = track({});
    expect(at(line, 0, 30)).toBe(CLAY);
    expect(at(line, 0, 0)).toBe(0);
    expect(at(line, 0, 24)).toBe(0);
    expect(at(track({ lanes: "8" }), 0, 27)).toBe(CLAY);
    expect(at(track({ width: "14" }), 0, 24)).toBe(CLAY);
    expect(at(track({ area: "yes" }), 0, 0)).toBe(CLAY);
    // A mistyped width would paint the town: such a track is a usual one.
    expect(at(track({ width: "1400" }), 0, 30)).toBe(CLAY);
    expect(at(track({ width: "1400" }), 0, 24)).toBe(0);
    expect(at(track({ width: "-5" }), 0, 28)).toBe(CLAY);
  });

  // Why this test matters: the ground must agree with the buildings drawn on
  // it. A garage under a park is not drawn, so it must not turn the park into
  // town; a block mapped only as building parts is drawn, so it must.
  it("counts the footprints the building mesh draws", () => {
    const tagged = (tags: Record<string, string>): number => {
      const block = quarter.map((f) => ({ ...f, tags }));
      return at(
        buildGroundTint(block, { ...wide, builtUpGround: true }),
        -230,
        10,
      );
    };
    expect(tagged({ building: "yes", location: "underground" })).toBe(0);
    expect(tagged({ building: "yes", layer: "-1" })).toBe(0);
    expect(tagged({ "building:part": "yes" })).toBe(RES);
  });

  // Why this test matters: the input may be a generator, which can be read
  // only once, and the town rule needs the features a second time.
  it("takes features that can be read only once", () => {
    const asked = { ...wide, builtUpGround: true };
    const once = buildGroundTint(new Set(features).values(), asked);
    expect(once.classes).toEqual(buildGroundTint(features, asked).classes);
  });

  // Why this test matters: every other scheme keeps its neutral ground, so
  // the rule must be asked for; without it the raster may not change.
  it("leaves unmapped ground neutral unless asked", () => {
    const off = buildGroundTint(features, wide);
    expect(new Set(off.classes)).toEqual(new Set([0, MEADOW]));
  });

  // Why this test matters: the case the rule is for, on real map data:
  // midtown Manhattan has next to no land use mapped between its houses.
  it("turns midtown Manhattan's unmapped ground into town", () => {
    const site = loadSite("manhattan-midtown");
    const all = parseOverpassJson(site.payload).features;
    const base = {
      ...options,
      parcels: false,
      frame: enuFrameAt(site.centre),
      window: site.bbox,
    };
    const neutral = (tint: GroundTint): number =>
      tint.classes.filter((v) => v === 0).length / tint.classes.length;
    expect(neutral(buildGroundTint(all, base))).toBeGreaterThan(0.15);
    expect(
      neutral(buildGroundTint(all, { ...base, builtUpGround: true })),
    ).toBeLessThan(0.05);
  });

  it("reaches the tint through the city's options", () => {
    const build = (builtUpGround?: boolean) =>
      buildCity(
        features,
        { frame },
        {
          window: wide.window,
          groundTint: true,
          parcels: false,
          ...(builtUpGround === undefined ? {} : { builtUpGround }),
        },
      ).groundTint as GroundTint;
    expect(at(build(true), -230, 10)).toBe(RES);
    expect(build().classes).toEqual(build(false).classes);
    expect(at(build(), -230, 10)).toBe(0);
  });
});
