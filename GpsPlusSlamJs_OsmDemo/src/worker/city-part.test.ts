/**
 * Why this file matters: what one build hands the page was assembled inside
 * the worker's entry file, which no test can import. The demo's own share of
 * it (areas cut to the drawn ground, the buildings and areas each marker
 * stands in, markers of places that exist only as a building, the counters of
 * the status line) was seen by nothing but a browser.
 */

import {
  enuFrameAt,
  featureKey,
  joinStreetLights,
  STREET_LIGHT_STRIDE,
  type OsmFeature,
} from "osm-h3";
import { describe, expect, it } from "vitest";

import { DEFAULT_COLOUR_SCHEME } from "../colour-schemes.js";
import type { Bounds } from "../fetch-extent.js";
import type { DemoCityChoices } from "./city-options.js";
import { buildCityPart, cityPartSteps, type Houses } from "./city-part.js";

/** A synthetic place: nothing here depends on where on Earth it is. */
const frame = enuFrameAt({ lat: 47, lng: 8 });
/** A box reaching `halfM` from the origin to every side. */
function boxOf(halfM: number): Bounds {
  const southWest = frame.toLatLng({ x: -halfM, y: -halfM });
  const northEast = frame.toLatLng({ x: halfM, y: halfM });
  return {
    south: southWest.lat,
    west: southWest.lng,
    north: northEast.lat,
    east: northEast.lng,
  };
}

const GROUND_M = 100;
const choices: DemoCityChoices = {
  window: boxOf(500),
  scheme: DEFAULT_COLOUR_SCHEME,
  groundTint: false,
  inventedRoofs: false,
  markings: true,
};

let nextId = 1;
function square(
  tags: Record<string, string>,
  x: number,
  y: number,
  size: number,
): OsmFeature {
  return {
    type: "way",
    id: nextId++,
    tags,
    geometry: [
      [x, y],
      [x + size, y],
      [x + size, y + size],
      [x, y + size],
      [x, y],
    ].map(([px, py]) => frame.toLatLng({ x: px!, y: py! })),
  };
}
const node = (
  tags: Record<string, string>,
  x: number,
  y: number,
): OsmFeature => ({
  type: "node",
  id: nextId++,
  tags,
  position: frame.toLatLng({ x, y }),
});

const build = (
  features: readonly OsmFeature[],
  over: Partial<DemoCityChoices> = {},
  clip = boxOf(500),
) =>
  buildCityPart({
    features,
    ground: { frame, groundHeightM: () => GROUND_M },
    clip,
    choices: { ...choices, ...over },
  });

const key = (feature: OsmFeature) => `${feature.type}/${feature.id}`;

describe("the areas", () => {
  // One unbounded area must not decide what a build costs, and the page draws
  // no ground beyond the window for the rest of it to lie on.
  it("cuts an area to the drawn ground, buildings not", () => {
    const park = square({ leisure: "park" }, -5_000, -5_000, 10_000);
    const house = square({ building: "yes", height: "9" }, 90, 0, 40);

    const { geometry } = build([park, house], {}, boxOf(100));

    const reachOf = (
      chunks: readonly { mesh: { positions: Float32Array } }[],
    ) =>
      Math.max(...chunks.flatMap((c) => [...c.mesh.positions]).map(Math.abs));
    expect(geometry.plateCount).toBe(1);
    expect(reachOf(geometry.plates)).toBeLessThan(150);
    expect(reachOf(geometry.buildings)).toBeGreaterThan(125);
  });
});

describe("the markers", () => {
  // The page moves a marker onto its building, and hides one that only repeats
  // the area under it; both need the host from here.
  it("names the building or the area a marker stands in", () => {
    const house = square({ building: "yes", height: "12" }, 0, 0, 20);
    const lot = square({ amenity: "parking" }, 50, 0, 40);
    const cafe = node({ amenity: "cafe" }, 10, 10);
    const parking = node({ amenity: "parking" }, 70, 20);
    const { geometry } = build([lot, cafe, house, parking]);

    const hostsOf = (feature: OsmFeature) =>
      geometry.poi.find((m) => m.feature === key(feature))?.hosts;
    expect(hostsOf(cafe)).toMatchObject([
      { layer: "buildings", feature: key(house), topM: GROUND_M + 12 },
    ]);
    expect(hostsOf(parking)).toMatchObject([
      { layer: "plates", feature: key(lot), topM: 0 },
    ]);
  });

  // A cafe mapped as its building and not as a point is ordinary tagging; it
  // would have no marker at all.
  it("marks a place that exists only as a building, on its roof", () => {
    const cafe = square(
      { building: "yes", height: "12", amenity: "cafe", name: "Corner" },
      0,
      0,
      20,
    );
    const { geometry } = build([cafe]);

    expect(geometry.poi).toHaveLength(1);
    const [marker] = geometry.poi;
    expect(marker).toMatchObject({
      feature: key(cafe),
      kind: "amenity=cafe",
      label: "cafe",
      groundHeightM: GROUND_M + 12,
    });
    // Over the house, at its anchor (the mean of the ring's points).
    const [host] = marker!.hosts!;
    expect(marker!.position).toEqual({ x: host!.x, y: host!.y });
    expect(Math.abs(host!.x - 10)).toBeLessThan(5);
  });

  it("marks a wall that is mapped as a building, on its top", () => {
    // WHY: a long thin wall is drawn as a barrier, which follows its hill, and
    // no longer as a building. The old town wall lost its marker with that.
    const wall: OsmFeature = {
      type: "way",
      id: nextId++,
      tags: {
        barrier: "city_wall",
        height: "10",
        building: "yes",
        amenity: "cafe",
      },
      geometry: [
        [0, 0],
        [200, 0],
        [200, 2],
        [0, 2],
        [0, 0],
      ].map(([x, y]) => frame.toLatLng({ x: x!, y: y! })),
    };
    const { geometry } = build([wall]);
    expect(geometry.volumes).toBe(0);
    expect(geometry.poi).toMatchObject([
      { feature: key(wall), groundHeightM: GROUND_M + 10 },
    ]);
  });

  it("marks a place once when the map has it as a point and a building", () => {
    const outline = square(
      { building: "yes", height: "12", amenity: "cafe" },
      0,
      0,
      20,
    );
    const point = node({ amenity: "cafe" }, 10, 10);
    const { geometry } = build([outline, point]);

    expect(geometry.poi.map((m) => m.feature)).toEqual([key(point)]);
  });

  it("makes no roof marker for a kind without a symbol", () => {
    const bench = square(
      { building: "yes", height: "12", amenity: "bench" },
      0,
      0,
      20,
    );
    expect(build([bench]).geometry.poi).toEqual([]);
  });
});

describe("what an earlier cell draws", () => {
  const without = (
    features: readonly OsmFeature[],
    skipped: readonly OsmFeature[],
  ) => {
    const keys = new Set<string>(skipped.map(key));
    return buildCityPart({
      features,
      ground: { frame, groundHeightM: () => GROUND_M },
      clip: boxOf(500),
      choices,
      skip: (feature) => keys.has(feature),
    }).geometry;
  };

  it("is left out of every list and count", () => {
    // WHY: two cells' files overlap. What both draw flickers where it is a
    // surface, and is counted twice in the status line.
    const everything = [
      square({ building: "yes", height: "12" }, 0, 0, 20),
      square({ leisure: "park" }, 0, 60, 20),
      square({ building: "yes", amenity: "cafe" }, 100, 0, 20),
      node({ natural: "tree" }, 40, 0),
      node({ highway: "street_lamp" }, 45, 0),
      node({ amenity: "cafe" }, 50, 0),
    ];
    expect(without(everything, [])).toEqual(build(everything).geometry);
    expect(without(everything, everything)).toEqual(build([]).geometry);
  });

  it("loses a square's surface alone when the square is built apart", () => {
    // WHY: a square at the edge of the cell's data is placed from more data.
    // Its marker and everything beside it stay with the cell, or they would
    // be drawn twice or not at all.
    const square_ = square(
      { highway: "pedestrian", area: "yes", amenity: "marketplace" },
      0,
      0,
      20,
    );
    const road = square({ highway: "residential" }, 100, 0, 20);
    const all = [square_, road];
    const part = buildCityPart({
      features: all,
      ground: { frame, groundHeightM: () => GROUND_M },
      clip: boxOf(500),
      choices,
      skipSquares: (feature) => feature === key(square_),
    }).geometry;
    const whole = build(all).geometry;
    expect(part.roads).toEqual(build([road]).geometry.roads);
    expect(part.poi).toEqual(whole.poi);
    expect(part.roadCount).toBe(whole.roadCount);
  });

  it("still carries the markers that stand on it", () => {
    // WHY: the house of the cell next door is on screen too. A marker that
    // does not know it stands inside the walls.
    const house = square({ building: "yes", height: "12" }, 0, 0, 20);
    const lot = square({ amenity: "parking" }, 50, 0, 40);
    const cafe = node({ amenity: "cafe" }, 10, 10);
    const parking = node({ amenity: "parking" }, 70, 20);
    const all = [house, lot, cafe, parking];
    const part = without(all, [house, lot]);
    expect(part.poi).toEqual(build(all).geometry.poi);
    expect(part).toMatchObject({ volumes: 0, plateCount: 0 });
  });

  it("still carries the markers in a wall that is mapped as a building", () => {
    // WHY: a long wall crosses from one cell into the next. A cafe in it that
    // only the later cell has stood on the ground inside the wall on screen.
    const wall: OsmFeature = {
      type: "way",
      id: nextId++,
      tags: { barrier: "city_wall", building: "yes", amenity: "cafe" },
      geometry: [
        [0, 0],
        [200, 0],
        [200, 2],
        [0, 2],
        [0, 0],
      ].map(([x, y]) => frame.toLatLng({ x: x!, y: y! })),
    };
    const cafe = node({ amenity: "cafe" }, 100, 1);
    const part = without([wall, cafe], [wall]);
    expect(part.poi[0]!.hosts).toMatchObject([{ feature: key(wall) }]);
    expect(part.poi).toEqual(build([wall, cafe]).geometry.poi);
    expect(part.barriers).toBe(0);
    // The wall's own marker comes with the wall, from the other cell.
    expect(build([wall]).geometry.poi).toHaveLength(1);
    expect(without([wall], [wall]).poi).toEqual([]);
  });

  it("gets no marker of its own, and its point marks the place for both", () => {
    const house = square({ building: "yes", amenity: "cafe" }, 0, 0, 20);
    const point = node({ amenity: "cafe" }, 10, 10);
    expect(without([house], [house]).poi).toEqual([]);
    // The point is drawn elsewhere: the house still needs no second marker.
    expect(without([house, point], [point]).poi).toEqual([]);
  });
});

describe("the houses ahead of the rest", () => {
  // WHY: their buffers move to the page while the streets are still built. In
  // the finished part they would be empty arrays, drawn as no house at all.
  it("are handed over once, before the streets, and are not in the part", () => {
    const features = [
      square({ building: "house" }, 0, 0, 10),
      square({ leisure: "park" }, 30, 30, 20),
    ];
    const job = {
      features,
      ground: { frame, groundHeightM: () => GROUND_M },
      clip: boxOf(500),
      choices,
    };
    const whole = buildCityPart(job).geometry;
    const handed: Houses[] = [];
    const steps = cityPartSteps({
      ...job,
      onHouses: (houses) => handed.push(houses),
    });
    let step = steps.next();
    while (step.done !== true && handed.length === 0) step = steps.next();
    // At a rest, so that a caller can send them on.
    expect(step.done).toBe(false);
    while (step.done !== true) step = steps.next();
    expect(handed).toHaveLength(1);
    expect(handed[0]).toMatchObject({ volumes: 1, buildings: whole.buildings });
    expect(step.value.geometry).toEqual({ ...whole, buildings: [] });
  });
});

describe("the counters and the choices", () => {
  it("counts what was built", () => {
    const { geometry } = build([
      square({ building: "yes", height: "12" }, 0, 0, 20),
      square({ building: "yes" }, 40, 0, 20),
      square({ leisure: "park" }, 0, 60, 20),
      {
        type: "way",
        id: nextId++,
        tags: { highway: "residential" },
        geometry: [
          frame.toLatLng({ x: -50, y: -20 }),
          frame.toLatLng({ x: 50, y: -20 }),
        ],
      },
    ]);
    expect(geometry).toMatchObject({
      volumes: 2,
      parts: 0,
      guessedHeights: 1,
      plateCount: 1,
      roadCount: 1,
      barriers: 0,
    });
  });

  // AR draws no ground plane, and the raster is about 4 MB.
  it("paints the land use only when asked", () => {
    const park = square({ leisure: "park" }, 0, 0, 100);
    expect(build([park]).groundTint).toBeUndefined();
    expect(build([park], { groundTint: true }).groundTint).toBeDefined();
  });

  // WHY THIS TEST MATTERS. The night's lights are a trial: a page that did not
  // ask must get neither their points nor a byte per road vertex.
  it("brings what is lit at night only when asked, on the city's ground", () => {
    const lamp = node({ highway: "street_lamp" }, 10, 10);
    const street: OsmFeature = {
      type: "way",
      id: nextId++,
      tags: { highway: "primary" },
      geometry: [-50, 50].map((x) => frame.toLatLng({ x, y: -20 })),
    };
    const plain = build([lamp, street]).geometry;
    expect(plain.streetLights).toBeUndefined();
    expect(plain.roads.some((chunk) => chunk.glow !== undefined)).toBe(false);
    const lit = build([lamp, street], { nightStreets: true }).geometry;
    expect(lit.roads.every((chunk) => chunk.glow !== undefined)).toBe(true);
    const [x, y, z] = lit.streetLights!;
    expect(x).toBeCloseTo(10, 1);
    expect(y).toBeGreaterThan(GROUND_M + 3);
    expect(z).toBeCloseTo(-10, 1);
    expect(lit.streetLights!.length).toBeGreaterThan(STREET_LIGHT_STRIDE);
  });

  // WHY THIS TEST MATTERS. The earlier of two cells draws what both have. Were
  // the lights left out by the same rule, the row along a shared road would be
  // the one of whichever cell the network brought first.
  it("brings the same lights whichever of two cells comes first", () => {
    const street = (y: number): OsmFeature => ({
      type: "way",
      id: nextId++,
      tags: { highway: "residential" },
      geometry: [-200, 200].map((x) => frame.toLatLng({ x, y })),
    });
    const shared = street(0);
    // Close enough that its own row, the earlier one, keeps the shared row away.
    const beside: OsmFeature = {
      type: "way",
      id: nextId++,
      tags: { highway: "residential" },
      geometry: [-190, 210].map((x) => frame.toLatLng({ x, y: 12 })),
    };
    const first = [beside, shared, street(60)];
    const second = [
      shared,
      ...[-150, -100, -50].map((x) => node({ highway: "street_lamp" }, x, 4)),
    ];
    const drawn = (...cells: OsmFeature[][]) =>
      joinStreetLights(
        cells.map((features, i) => {
          const earlier = new Set(cells.slice(0, i).flat().map(featureKey));
          const { geometry } = buildCityPart({
            features,
            ground: { frame, groundHeightM: () => GROUND_M },
            clip: boxOf(500),
            choices: { ...choices, nightStreets: true },
            skip: (key) => earlier.has(key),
          });
          return {
            lights: geometry.streetLights!,
            shift: { x: 0, y: 0, up: 0 },
          };
        }),
      );
    const one = drawn(first, second);
    expect(one.length).toBeGreaterThan(10 * STREET_LIGHT_STRIDE);
    expect(drawn(second, first)).toEqual(one);
  });
});
