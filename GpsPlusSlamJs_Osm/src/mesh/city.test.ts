import { TUNNEL_DARK_RGB } from "./tunnel-mouths.js";
import { describe, expect, it } from "vitest";

import {
  featureKey,
  type OsmFeature,
  type OsmFeatureKey,
} from "../model/osm-feature.js";
import { parseOverpassJson } from "../model/overpass-parser.js";
import { CORPUS_SITES } from "../places/sites.js";
import { loadSite } from "../test-utils/load-fixtures.js";
import {
  buildCity,
  buildCityGroundTint,
  cityGround,
  KeptBuildings,
  type CityOptions,
} from "./city.js";
import { enuFrameAt } from "./enu.js";
import { barrierColour } from "./barrier-colours.js";
import { DEFAULT_CITY_COLOUR_SCHEME } from "./colour-scheme.js";
import {
  FLAT_ROOF_TONES,
  PITCHED_ROOF_TONES,
  WALL_TONES,
  allPaletteColours,
  seededBuildingColours,
} from "./building-palette.js";
import {
  DEFAULT_ROAD_COLOURS,
  roadColour,
  parseOsmColour,
} from "./feature-colours.js";
import { roadGroundIndex } from "./road-surface.js";
import { buildRoads, roadWidthM } from "./roads.js";
import { srgbToLinear } from "./srgb.js";

/**
 * `buildCity` is the city a renderer draws: buildings (with their parts and
 * the barriers drawn among them), coloured per feature, chunked, and trees.
 * It was assembled inline in OsmDemo's worker until the globe became the
 * library's second consumer, so
 * these tests pin what both apps now share.
 */
const ORIGIN = { lat: 50.9413, lng: 6.9583 };
const frame = enuFrameAt(ORIGIN);
/** The fetched window every build is given: wide enough for every test feature. */
const W = { south: 50.9, west: 6.9, north: 51.0, east: 7.0 };

function outline(colour: string): OsmFeature {
  return {
    type: "way",
    id: 1,
    tags: { building: "cathedral", "building:colour": colour },
    geometry: [
      { lat: 50.9413, lng: 6.9583 },
      { lat: 50.9413, lng: 6.9593 },
      { lat: 50.9418, lng: 6.9593 },
      { lat: 50.9418, lng: 6.9583 },
      { lat: 50.9413, lng: 6.9583 },
    ],
  };
}

function tower(tags: Record<string, string> = {}): OsmFeature {
  return {
    type: "way",
    id: 2,
    tags: { "building:part": "yes", height: "157", ...tags },
    geometry: [
      // THE PART FILLS ITS OUTLINE. Since the 2026-11-07 coverage rule
      // (`part-coverage.ts`) an outline is hidden only when its parts cover
      // 90 % of it; a small tower inside a large outline now draws both, and
      // `s3db-parts.test.ts` pins that case. These tests are about the filled one.
      { lat: 50.9413, lng: 6.9583 },
      { lat: 50.9413, lng: 6.9593 },
      { lat: 50.9418, lng: 6.9593 },
      { lat: 50.9418, lng: 6.9583 },
      { lat: 50.9413, lng: 6.9583 },
    ],
  };
}

const WALL: OsmFeature = {
  type: "way",
  id: 3,
  tags: { barrier: "wall", height: "3" },
  geometry: [
    { lat: 50.9411, lng: 6.9581 },
    { lat: 50.9411, lng: 6.9586 },
  ],
};

const TREE: OsmFeature = {
  type: "node",
  id: 4,
  tags: { natural: "tree" },
  position: { lat: 50.9409, lng: 6.959 },
};

const colours = (city: ReturnType<typeof buildCity>) =>
  [...city.buildings.flatMap((c) => [...(c.colors ?? [])])].slice(0, 3);

/** A packed 0xrrggbb as the chunk stores it: 0-1 per channel. */
const unpacked = (c: number) =>
  [(c >> 16) & 0xff, (c >> 8) & 0xff, c & 0xff].map((v) =>
    Math.fround(v / 255),
  );

/**
 * A packed 0xrrggbb as a BUILDING chunk stores it: linear light, 0-1 per
 * channel (roads stay raw, see `unpacked`).
 */
const linearUnpacked = (c: number) =>
  [(c >> 16) & 0xff, (c >> 8) & 0xff, c & 0xff].map((v) =>
    Math.fround(srgbToLinear(v / 255)),
  );

describe("buildCity", () => {
  it("builds the volumes, the barriers among them and the trees", () => {
    const city = buildCity(
      [outline("#cc2200"), tower(), WALL, TREE],
      {
        frame,
      },
      { window: W },
    );
    // The outline with a part is drawn through its part only.
    expect(city.volumes.map((v) => v.feature)).toEqual(["way/2"]);
    expect(city.barriers).toHaveLength(1);
    expect(city.trees).toHaveLength(1);
    expect(city.buildings.length).toBeGreaterThan(0);
  });

  // WHY: a `building:part` takes its PARENT's colour (the parts of one
  // building are one building; colouring them separately stripes a cathedral
  // by whichever part carried a tag). OsmDemo's worker did this inline.
  it("colours a part by its parent", () => {
    const underRed = colours(
      buildCity([outline("#cc2200"), tower()], { frame }, { window: W }),
    );
    const underBlue = colours(
      buildCity([outline("#0044cc"), tower()], { frame }, { window: W }),
    );
    // Exactly the parent's colour (its type counts too, not only its tag).
    expect(underRed).toEqual(linearUnpacked(0xcc2200));
    expect(underRed).not.toEqual(underBlue);
  });

  // WHY: a barrier drawn among the
  // buildings takes its own muted kind colour, not a building's grey; before,
  // every wall, hedge and fence was drawn as a building.
  it("colours a barrier by its kind, in linear light like the buildings", () => {
    const city = buildCity([WALL], { frame }, { window: W });
    expect(colours(city)).toEqual(linearUnpacked(barrierColour(WALL.tags)));
    expect(WALL_TONES).not.toContain(barrierColour(WALL.tags));
  });

  // WHY: the roof
  // colour is painted inside `chunkMeshes` (`roofOf`), and the linear
  // conversion must wrap that whole call, or the roofs stay raw sRGB next to
  // linear walls and the two-toned city returns. The red and black roof tests
  // cannot see this: 0 and 255 are the same in both spaces. Mid-grey 0x80 is
  // 0.2158605 linear and 0.5019608 raw.
  it("gives a mid-grey roof:colour to the roof vertices in linear light", () => {
    const house: OsmFeature = {
      ...outline("#000000"),
      tags: {
        building: "house",
        "building:colour": "#000000",
        "roof:colour": "#808080",
      },
    };
    const values = buildCity(
      [house],
      { frame },
      { window: W },
    ).buildings.flatMap((c) => [...(c.colors ?? [])]);
    expect(values.length).toBeGreaterThan(0);
    const grey = values.filter((v) => v !== 0);
    // Some vertices are the roof (and only the roof is grey), and every one
    // of them is linear.
    expect(grey.length).toBeGreaterThan(0);
    for (const v of grey) expect(v).toBeCloseTo(0.2158605, 6);
  });

  it("stands on the ground it is given", () => {
    const city = buildCity(
      [outline("#cc2200"), tower()],
      {
        frame,
        groundHeightM: () => 500,
      },
      { window: W },
    );
    let minY = Infinity;
    for (const chunk of city.buildings) {
      const p = chunk.mesh.positions;
      for (let i = 1; i < p.length; i += 3) minY = Math.min(minY, p[i]!);
    }
    expect(minY).toBeCloseTo(500, 3);
  });

  // WHY: the AR shell shader's phase per feature must not re-shuffle on a
  // rebuild, or the city visibly re-randomises whenever a tile loads.
  it("gives each feature a stable shell phase in [0, 1)", () => {
    const a = buildCity(
      [outline("#cc2200"), tower(), WALL],
      { frame },
      { window: W },
    );
    const b = buildCity(
      [outline("#cc2200"), tower(), WALL],
      { frame },
      { window: W },
    );
    const ra = a.buildings.flatMap((c) => [...(c.featureRand ?? [])]);
    const rb = b.buildings.flatMap((c) => [...(c.featureRand ?? [])]);
    expect(ra.length).toBeGreaterThan(0);
    expect(ra).toEqual(rb);
    for (const r of ra) {
      expect(r).toBeGreaterThanOrEqual(0);
      expect(r).toBeLessThan(1);
    }
  });

  it("builds nothing from nothing", () => {
    const city = buildCity([], { frame }, { window: W });
    expect(city.volumes).toEqual([]);
    expect(city.buildings).toEqual([]);
    expect(city.trees).toEqual([]);
  });
});

describe("cityGround", () => {
  it("is flat (no sampler) without a field", () => {
    const ground = cityGround(frame, undefined);
    expect(ground.frame).toBe(frame);
    expect(ground.groundHeightM).toBeUndefined();
  });

  // WHY: the ground sampler is the field read at the frame's ENU position of
  // a lat/lng; deriving it twice is how two layers ended up on two surfaces.
  it("reads the field at the position's ENU metres", () => {
    const seen: { x: number; y: number }[] = [];
    const ground = cityGround(frame, {
      heightAt: (p) => {
        seen.push(p);
        return 42;
      },
    });
    const there = { lat: ORIGIN.lat + 0.001, lng: ORIGIN.lng };
    expect(ground.groundHeightM?.(there)).toBe(42);
    expect(seen[0]?.y).toBeCloseTo(frame.toEnu(there).y, 9);
  });
});

// WHY: a city's heights are
// sampled in a window around its origin (2.4 km in each direction), and
// outside it the field clamps the edge heights outward, so a building there
// stands on made-up ground. OsmDemo hides it with its far plane; the globe
// sees it from 30 km. `withinM` keeps only what stands inside the window.
describe("buildCity within a window", () => {
  const near = outline("#cc2200");
  // About 3.3 km north of the origin.
  const far: OsmFeature = {
    type: "way",
    id: 9,
    tags: { building: "house" },
    geometry: [
      { lat: 50.9713, lng: 6.9583 },
      { lat: 50.9713, lng: 6.9585 },
      { lat: 50.9715, lng: 6.9585 },
      { lat: 50.9715, lng: 6.9583 },
      { lat: 50.9713, lng: 6.9583 },
    ],
  };
  const farTree: OsmFeature = {
    type: "node",
    id: 8,
    tags: { natural: "tree" },
    position: { lat: 50.9713, lng: 6.959 },
  };

  // A wall about 3.3 km north, beside the far house.
  const farWall: OsmFeature = {
    type: "way",
    id: 7,
    tags: { barrier: "wall", height: "3" },
    geometry: [
      { lat: 50.9711, lng: 6.9581 },
      { lat: 50.9711, lng: 6.9586 },
    ],
  };

  it("drops volumes, barriers and trees whose position lies outside the window", () => {
    const city = buildCity(
      [near, far, TREE, farTree, WALL, farWall],
      { frame },
      { window: W, withinM: 2400 },
    );
    expect(city.volumes.map((v) => v.feature)).toEqual(["way/1"]);
    expect(city.barriers.map((b) => b.feature)).toEqual(["way/3"]);
    expect(city.trees.map((t) => t.feature)).toEqual(["node/4"]);
  });

  it("keeps everything without a window", () => {
    const city = buildCity(
      [near, far, TREE, farTree],
      { frame },
      { window: W },
    );
    expect(city.volumes).toHaveLength(2);
    expect(city.trees).toHaveLength(2);
  });

  it("refuses a window that is not a positive number", () => {
    for (const withinM of [0, -1, Number.NaN]) {
      expect(() =>
        buildCity([near], { frame }, { window: W, withinM }),
      ).toThrow(RangeError);
    }
  });
});

// WHY (the globe's city must draw the roads OsmDemo draws): the roads and
// paths are part of the city both apps draw, built and coloured once here
// (OsmDemo's worker chunked and coloured them inline), and only when asked,
// so a consumer that draws none builds none.
describe("buildCity with roads", () => {
  const ROAD: OsmFeature = {
    type: "way",
    id: 20,
    tags: { highway: "residential", surface: "asphalt" },
    geometry: [
      { lat: 50.9412, lng: 6.958 },
      { lat: 50.9412, lng: 6.9595 },
    ],
  };
  const PATH: OsmFeature = {
    type: "way",
    id: 21,
    tags: { highway: "footway" },
    geometry: [
      { lat: 50.9416, lng: 6.958 },
      { lat: 50.9418, lng: 6.959 },
    ],
  };
  const FAR_ROAD: OsmFeature = {
    type: "way",
    id: 22,
    tags: { highway: "residential" },
    geometry: [
      { lat: 50.9712, lng: 6.958 },
      { lat: 50.9712, lng: 6.9595 },
    ],
  };
  const TUNNEL: OsmFeature = {
    type: "way",
    id: 23,
    tags: { highway: "primary", tunnel: "yes" },
    geometry: [
      { lat: 50.9414, lng: 6.958 },
      { lat: 50.9414, lng: 6.9595 },
    ],
  };

  it("builds no roads unless asked", () => {
    const city = buildCity([ROAD, PATH], { frame }, { window: W });
    expect(city.roads).toEqual([]);
    expect(city.roadCount).toBe(0);
  });

  it("builds the roads and the paths, chunked and coloured by class and surface, never a tunnel", () => {
    const city = buildCity(
      [ROAD, PATH, TUNNEL],
      { frame },
      { window: W, roads: true },
    );
    expect(city.roadCount).toBe(2);
    expect(city.roads.length).toBeGreaterThan(0);
    const colours = new Set<string>();
    for (const chunk of city.roads) {
      const c = chunk.colors ?? new Float32Array(0);
      for (let i = 0; i < c.length; i += 3) {
        colours.add(`${c[i]},${c[i + 1]},${c[i + 2]}`);
      }
    }
    const asKey = (rgb: number) => unpacked(rgb).join(",");
    expect(colours).toEqual(
      new Set([asKey(roadColour(ROAD.tags)), asKey(roadColour(PATH.tags))]),
    );
  });

  it("drapes the roads on the ground it is given", () => {
    const city = buildCity(
      [ROAD],
      { frame, groundHeightM: (p) => 400 + (p.lng - 6.958) * 10_000 },
      { window: W, roads: true },
    );
    const ys: number[] = [];
    for (const chunk of city.roads) {
      const p = chunk.mesh.positions;
      for (let i = 1; i < p.length; i += 3) ys.push(p[i]!);
    }
    // A road 105 m long rising 15 m: a ribbon follows it, a box would not.
    expect(Math.min(...ys)).toBeLessThan(402);
    expect(Math.max(...ys)).toBeGreaterThan(413);
  });

  // WHY (a look decision stays switchable): an audit or a before/after page
  // must reach the road lift and the mitre through `buildCity`, the one way
  // every app builds its roads.
  it("takes the road options through to the builder", () => {
    const heights = (roads: Parameters<typeof buildCity>[2]["roads"]) => {
      const ys: number[] = [];
      for (const chunk of buildCity(
        [ROAD, PATH],
        { frame },
        { window: W, roads },
      ).roads) {
        const p = chunk.mesh.positions;
        for (let i = 1; i < p.length; i += 3) ys.push(p[i]!);
      }
      return ys;
    };
    // The default lifts the classes off the ground; a rank step of 0 does not.
    expect(Math.max(...heights(true))).toBeGreaterThan(0);
    expect(heights({ rankStepM: 0 }).every((y) => y === 0)).toBe(true);
    expect(Math.max(...heights({ mitreLimit: 4 }))).toBeGreaterThan(0);

    // A 90 degree corner: mitred at the default limit, bevelled at 1.2.
    const corner: OsmFeature = {
      type: "way",
      id: 24,
      tags: { highway: "residential" },
      geometry: [
        { lat: 50.9412, lng: 6.958 },
        { lat: 50.9412, lng: 6.9585 },
        { lat: 50.9416, lng: 6.9585 },
      ],
    };
    const triangles = (roads: Parameters<typeof buildCity>[2]["roads"]) =>
      buildCity([corner], { frame }, { window: W, roads }).roads.reduce(
        (sum, chunk) => sum + chunk.mesh.indices.length / 3,
        0,
      );
    expect(triangles({ mitreLimit: 1.2 })).toBe(triangles(true) + 1);
    expect(triangles({})).toBe(triangles(true));
  });

  /** Every colour in the road chunks. */
  const colourKeys = (city: ReturnType<typeof buildCity>) => {
    const keys = new Set<string>();
    for (const chunk of city.roads) {
      const c = chunk.colors ?? new Float32Array(0);
      for (let i = 0; i < c.length; i += 3) {
        keys.add(`${c[i]},${c[i + 1]},${c[i + 2]}`);
      }
    }
    return keys;
  };

  // WHY: zebras and squares are a look decision a page can switch, and
  // buildCity is the one way every app builds roads. On by default with the
  // roads, they land in the road chunks in the scheme colour (one draw);
  // markings: false must give exactly the roads without them.
  it("draws zebras and pedestrian areas with the roads, switchable off", () => {
    const enu = (x: number, y: number) => frame.toLatLng({ x, y });
    const zebra: OsmFeature = {
      type: "way",
      id: 31,
      tags: { highway: "footway", footway: "crossing", crossing: "zebra" },
      geometry: [enu(0, -4), enu(0, 4)],
    };
    const square: OsmFeature = {
      type: "way",
      id: 32,
      tags: { highway: "pedestrian", area: "yes" },
      geometry: [enu(20, 0), enu(40, 0), enu(40, 20), enu(20, 20), enu(20, 0)],
    } as unknown as OsmFeature;
    const features = [ROAD, zebra, square];
    const on = buildCity(features, { frame }, { window: W, roads: true });
    expect(on.zebraStripeCount).toBe(8);
    expect(on.pedestrianAreaCount).toBe(1);
    expect(
      colourKeys(on).has(unpacked(DEFAULT_ROAD_COLOURS.markings).join(",")),
    ).toBe(true);
    const off = buildCity(
      features,
      { frame },
      { window: W, roads: { markings: false } },
    );
    expect(off.zebraStripeCount).toBe(0);
    expect(off.pedestrianAreaCount).toBe(0);
    // Off adds nothing; on adds two triangles a stripe plus the square.
    const triangles = (city: ReturnType<typeof buildCity>) =>
      city.roads.reduce((n, c) => n + c.mesh.indices.length / 3, 0);
    expect(triangles(off)).toBe(
      triangles(
        buildCity(
          [ROAD, zebra],
          { frame },
          { window: W, roads: { markings: false } },
        ),
      ),
    );
    expect(triangles(on)).toBeGreaterThanOrEqual(triangles(off) + 2 * 8 + 2);
  });

  // WHY: the tracks share the roads' draw call, so a page pays nothing extra
  // for them, and a cell drawn by another build must not bring them again.
  it("draws tracks in the road chunks, switchable off and skipped by key", () => {
    const rail: OsmFeature = {
      ...ROAD,
      id: 77,
      tags: { railway: "rail" },
    };
    const on = buildCity([ROAD, rail], { frame }, { window: W, roads: true });
    expect(on.trackCount).toBe(1);
    expect(on.roadCount).toBe(1);
    expect(on.roads).toHaveLength(1);
    const { trackBed, trackRail } = DEFAULT_ROAD_COLOURS;
    for (const colour of [trackBed, trackRail]) {
      expect(colourKeys(on).has(unpacked(colour).join(","))).toBe(true);
    }
    const without = buildCity([ROAD], { frame }, { window: W, roads: true });
    for (const off of [
      buildCity(
        [ROAD, rail],
        { frame },
        { window: W, roads: { tracks: false } },
      ),
      buildCity(
        [ROAD, rail],
        { frame },
        {
          window: W,
          roads: true,
          skip: (key) => key === featureKey(rail),
        },
      ),
    ]) {
      expect(off.trackCount).toBe(0);
      expect(off.roads).toEqual(without.roads);
    }
    expect(buildCity([rail], { frame }, { window: W }).trackCount).toBe(0);
  });

  // WHY THESE TWO MATTER: a road ribbon samples the ground only at its own
  // vertices and is a straight chord between them, while a stripe or a
  // square's vertex sampled the ground under itself. On curved ground the two
  // part by metres (measured on the corpus: paint up to 0.77 m under the road,
  // squares up to 1.8 m over a road crossing them), far past the 5-8 mm
  // clearances. Here the road has vertices only at its two ends, 50 m out,
  // and the ground is a parabola, so its chord and the ground under the
  // crossing part by 25 m.
  describe("markings and squares on curved ground follow the road surface", () => {
    const enu = (x: number, y: number) => frame.toLatLng({ x, y });
    const road: OsmFeature = {
      type: "way",
      id: 41,
      tags: { highway: "residential" },
      geometry: [enu(-50, 0), enu(50, 0)],
    };
    const parabola =
      (sign: number) =>
      (p: { lat: number; lng: number }): number =>
        sign * (frame.toEnu(p).x / 10) ** 2;
    /**
     * The road-chunk vertices within 10 m east or west of the crossing, of
     * one colour when `colour` is given (the road itself has none there).
     */
    const nearCrossing = (
      city: ReturnType<typeof buildCity>,
      colour?: readonly number[],
    ) => {
      const out: { x: number; up: number; north: number }[] = [];
      for (const chunk of city.roads) {
        const p = chunk.mesh.positions;
        const c = chunk.colors ?? new Float32Array(0);
        for (let i = 0; i < p.length; i += 3) {
          const ofColour =
            colour === undefined ||
            [c[i], c[i + 1], c[i + 2]].join(",") === colour.join(",");
          if (Math.abs(p[i]!) <= 10 && ofColour) {
            out.push({ x: p[i]!, up: p[i + 1]!, north: -p[i + 2]! });
          }
        }
      }
      return out;
    };

    it("paints a zebra over the road surface, not under it", () => {
      const zebra: OsmFeature = {
        type: "way",
        id: 42,
        tags: { highway: "footway", footway: "crossing", crossing: "zebra" },
        geometry: [enu(0, -4), enu(0, 4)],
      };
      const city = buildCity(
        [road, zebra],
        { frame, groundHeightM: parabola(1) },
        { window: W, roads: true },
      );
      expect(city.zebraStripeCount).toBeGreaterThan(0);
      const paint = nearCrossing(city, unpacked(DEFAULT_ROAD_COLOURS.markings));
      expect(paint.length).toBe(4 * city.zebraStripeCount);
      // The stripes run past the kerb (the crossing is 8 m, the road 6 m);
      // there they lie on the ground, as the pavement does.
      const half = roadWidthM(road.tags) / 2;
      const onRoad = paint.filter((v) => Math.abs(v.north) < half);
      expect(onRoad.length).toBeGreaterThan(0);
      // The road's surface here is its chord: the ground at its ends (25 m)
      // plus its lift (at most 3.4 steps); the paint is above all of it.
      for (const v of onRoad) expect(v.up).toBeGreaterThan(25 + 3.4 * 0.005);
    });

    // WHY: the road here lies on its chord, over the ground. Rails that took
    // the ground would sink under their street, and rails that took any road
    // would climb to a bridge.
    it("lays a tram's rails on its road, not on one far over it", () => {
      const tram: OsmFeature = {
        type: "way",
        id: 44,
        tags: { railway: "tram" },
        geometry: [enu(-10, 0), enu(10, 0)],
      };
      const railHeights = (scale: number) =>
        nearCrossing(
          buildCity(
            [road, tram],
            { frame, groundHeightM: (p) => scale * parabola(1)(p) },
            { window: W, roads: true },
          ),
          unpacked(DEFAULT_ROAD_COLOURS.trackRail),
        ).map((v) => v.up);
      // The ends of the road are at 0.25 m, the tram's own ground at 0.01 m.
      const inRoad = railHeights(0.01);
      expect(inRoad).toHaveLength(8);
      for (const up of inRoad) expect(up).toBeCloseTo(0.25 + 0.035, 3);
      // A road 25 m up is another level.
      const underRoad = railHeights(1);
      expect(underRoad.length).toBeGreaterThan(0);
      for (const up of underRoad) expect(up).toBeLessThan(1.1);
    });

    // WHY: a flat height model lays a road bridge hardly over its track, and
    // the rails climbed onto the bridge and ran across it.
    it("leaves a track under a low road bridge", () => {
      const span = { ...road, tags: { ...road.tags, bridge: "yes" } };
      const across: OsmFeature = {
        type: "way",
        id: 45,
        tags: { railway: "rail" },
        geometry: [enu(0, -30), enu(0, 30)],
      };
      const highest = (track: OsmFeature): number =>
        Math.max(
          ...nearCrossing(
            buildCity(
              [span, track],
              // The bridge from bank to bank at 0.3 m, the land under it at 0.
              { frame, groundHeightM: (p) => 0.012 * parabola(1)(p) },
              { window: W, roads: true },
            ),
            unpacked(DEFAULT_ROAD_COLOURS.trackRail),
          ).map((v) => v.up),
        );
      expect(highest(across)).toBeCloseTo(0.08, 2);
    });

    // WHY: a pillar nobody draws is no pillar. It rides in the road chunks, in
    // the colour of the bridge, and goes with the bridge when another cell
    // draws that.
    it("stands a high bridge on pillars, and leaves out a skipped one's", () => {
      const span = { ...road, tags: { ...road.tags, bridge: "yes" } };
      const lowest = (skip?: () => boolean): number =>
        Math.min(
          ...nearCrossing(
            buildCity(
              [span],
              { frame, groundHeightM: (p) => 0.3 * parabola(1)(p) },
              { window: W, roads: true, ...(skip && { skip }) },
            ),
          ).map((v) => v.up),
        );
      // The deck is at 7.5 m, the valley at 0.
      expect(lowest()).toBeLessThan(1);
      expect(lowest(() => true)).toBe(Infinity);
    });

    // WHY: a street that ends on bare ground looks forgotten. The mouth goes
    // with its tunnel when another cell draws that.
    it("marks where a street goes under, and leaves out a skipped one", () => {
      const tunnel: OsmFeature = {
        type: "way",
        id: 46,
        tags: { highway: "residential", tunnel: "yes", layer: "-1" },
        geometry: [enu(50, 0), enu(100, 0)],
      };
      const darkIn = (options: Pick<CityOptions, "skip" | "streets"> = {}) =>
        buildCity(
          [road, tunnel],
          { frame, groundHeightM: () => 0 },
          { window: W, roads: true, ...options },
        ).roads.flatMap(({ colors }) => {
          const dark = unpacked(TUNNEL_DARK_RGB).join(",");
          const c = [...(colors ?? [])];
          return c.filter(
            (_, i) => i % 3 === 0 && c.slice(i, i + 3).join(",") === dark,
          );
        }).length;
      expect(darkIn()).toBe(4);
      expect(darkIn({ skip: (key) => key === "way/46" })).toBe(0);
      // A STREET ONLY ANOTHER CELL HAS runs over the ramp: none lies on it.
      const over: OsmFeature = {
        type: "way",
        id: 47,
        tags: { highway: "residential" },
        geometry: [enu(55, -30), enu(55, 30)],
      };
      expect(darkIn({ streets: [over] })).toBe(0);
    });

    // WHY: near its banks each way of a bridge goes back to its own height, and
    // a tram's rails would sink into the road they share the bridge with.
    it("lays a tram on the road of its bridge", () => {
      const tram: OsmFeature = {
        type: "way",
        id: 46,
        tags: { railway: "tram", bridge: "yes" },
        geometry: [enu(-8, 1), enu(8, 1)],
      };
      const span = {
        ...road,
        tags: { ...road.tags, bridge: "yes" },
        geometry: [enu(-8, 0), enu(8, 0)],
      };
      // The banks are 0.3 m higher at the road than at the tram.
      const banks = (p: { lat: number; lng: number }): number => {
        const { x, y } = frame.toEnu(p);
        return Math.abs(x) > 7.9 && y < 0.2 ? 0.3 : 0;
      };
      const ends = nearCrossing(
        buildCity(
          [span, tram],
          { frame, groundHeightM: banks },
          { window: W, roads: true },
        ),
        unpacked(DEFAULT_ROAD_COLOURS.trackRail),
      ).filter(({ x }) => Math.abs(x) > 7.9);
      expect(ends).toHaveLength(8);
      for (const { up } of ends) expect(up).toBeCloseTo(0.335, 2);
    });

    it("keeps a square under a road that crosses it", () => {
      const square: OsmFeature = {
        type: "way",
        id: 43,
        tags: { highway: "pedestrian", area: "yes" },
        geometry: [
          enu(-10, -10),
          enu(10, -10),
          enu(10, 10),
          enu(-10, 10),
          enu(-10, -10),
        ],
      } as unknown as OsmFeature;
      const city = buildCity(
        [road, square],
        { frame, groundHeightM: parabola(-1) },
        { window: W, roads: true },
      );
      expect(city.pedestrianAreaCount).toBe(1);
      const ribbons = buildRoads([road], {
        frame,
        groundHeightM: parabola(-1),
      });
      const roadAt = roadGroundIndex(ribbons).lowestAt;
      const under = nearCrossing(
        city,
        unpacked(roadColour(square.tags, DEFAULT_ROAD_COLOURS)),
      ).flatMap(({ x, up, north }) => {
        const roadM = roadAt({ x, y: north });
        return roadM === undefined
          ? []
          : [{ up, roadM, groundM: -x * x * 0.01 }];
      });
      // Some of it lies where the ground is over the road, or the ground alone
      // would do.
      expect(under.some((v) => v.groundM > v.roadM + 0.005)).toBe(true);
      const lift = ribbons[0]!.liftM;
      for (const v of under) expect(v.up).toBeLessThan(v.roadM + lift);
    });
  });

  // WHY: `roads` comes from a consumer's options object, often parsed JSON,
  // where an absent value is easily `null`. Read as an object it threw a
  // TypeError from the destructuring; it means "no roads", as false does.
  it("treats roads: null like false", () => {
    const city = buildCity(
      [ROAD],
      { frame },
      {
        window: W,
        roads: null as unknown as Parameters<typeof buildCity>[2]["roads"],
      },
    );
    expect(city.roads).toEqual([]);
    expect(city.roadCount).toBe(0);
  });

  it("refuses invalid road options as the builder does", () => {
    expect(() =>
      buildCity([ROAD], { frame }, { window: W, roads: { mitreLimit: 0.5 } }),
    ).toThrow(RangeError);
    expect(() =>
      buildCity([ROAD], { frame }, { window: W, roads: { rankStepM: -1 } }),
    ).toThrow(RangeError);
  });

  it("keeps only the roads inside the window", () => {
    const city = buildCity(
      [ROAD, FAR_ROAD],
      { frame },
      { window: W, roads: true, withinM: 2400 },
    );
    expect(city.roadCount).toBe(1);
  });
});

/**
 * WHY: the city takes V2's look, so
 * an untagged building takes warm seeded tones from its own key, the same on
 * every reload, and the class colours stay reachable only behind
 * `palette: "class"`. Each failure here is silent on screen: a city of one
 * tone, a striped cathedral, a roof painted as a wall.
 */
describe("buildCity's seeded palette", () => {
  const house = (id: number, tags: Record<string, string>): OsmFeature => ({
    ...outline("#000000"),
    id,
    tags,
  });
  /** The distinct linear colours a city's building chunks carry. */
  const triples = (city: ReturnType<typeof buildCity>): Set<string> => {
    const out = new Set<string>();
    for (const chunk of city.buildings) {
      const c = chunk.colors ?? [];
      for (let i = 0; i < c.length; i += 3) {
        out.add(`${c[i]},${c[i + 1]},${c[i + 2]}`);
      }
    }
    return out;
  };
  const key = (rgb: number) => linearUnpacked(rgb).join(",");

  it("paints an untagged house's walls and flat roof from its key, by default", () => {
    const tags = { building: "house" };
    const expected = seededBuildingColours(tags, undefined, "way/9", false);
    const got = triples(buildCity([house(9, tags)], { frame }, { window: W }));
    expect(got).toEqual(new Set([key(expected.wall), key(expected.roof)]));
    expect(FLAT_ROOF_TONES).toContain(expected.roof);
  });

  it("gives a pitched roof a clay or slate tone", () => {
    const tags = { building: "house", "roof:shape": "gabled" };
    const expected = seededBuildingColours(tags, undefined, "way/9", true);
    expect(PITCHED_ROOF_TONES).toContain(expected.roof);
    const got = triples(buildCity([house(9, tags)], { frame }, { window: W }));
    expect(got).toEqual(new Set([key(expected.wall), key(expected.roof)]));
  });

  it("gives a pitched-tagged roof the ladder drew as a flat lid a flat grey", () => {
    // Why: the colour follows the DRAWN roof, not the tag. An L above the
    // skeleton's corner cap whose rectangle would span its yard is drawn as a
    // prism (a flat lid at the ridge); clay on a flat lid reads as a red flat
    // roof, which V2 never drew.
    const corners: { x: number; y: number }[] = [];
    for (let i = 0; i < 300; i++) corners.push({ x: (20 * i) / 300, y: 0 });
    const ring = [
      ...corners,
      { x: 20, y: 0 },
      { x: 20, y: 8 },
      { x: 8, y: 8 },
      { x: 8, y: 20 },
      { x: 0, y: 20 },
    ];
    const geometry = [...ring, ring[0] as { x: number; y: number }].map((p) =>
      frame.toLatLng(p),
    );
    const tags = { building: "house", "roof:shape": "hipped", height: "11" };
    const city = buildCity(
      [{ type: "way", id: 9, tags, geometry }],
      { frame },
      { window: W },
    );
    expect(city.volumes[0]?.roofMethods).toEqual(["prism"]);
    const expected = seededBuildingColours(tags, undefined, "way/9", false);
    expect(FLAT_ROOF_TONES).toContain(expected.roof);
    expect(triples(city)).toEqual(
      new Set([key(expected.wall), key(expected.roof)]),
    );
  });

  it("is the same city for the same features", () => {
    const features = [1, 2, 3].map((id) => house(id, { building: "yes" }));
    expect(triples(buildCity(features, { frame }, { window: W }))).toEqual(
      triples(buildCity(features, { frame }, { window: W })),
    );
  });

  it("gives an untagged part its outline's seeded colours", () => {
    const parent = house(1, { building: "church" });
    const part = { ...tower(), tags: { "building:part": "yes", height: "20" } };
    const expected = seededBuildingColours({}, undefined, "way/1", false);
    expect(
      triples(buildCity([parent, part], { frame }, { window: W })),
    ).toEqual(new Set([key(expected.wall), key(expected.roof)]));
  });

  it("ignores building:material", () => {
    const plain = { building: "house" };
    const brick = { building: "house", "building:material": "brick" };
    expect(
      triples(buildCity([house(9, brick)], { frame }, { window: W })),
    ).toEqual(triples(buildCity([house(9, plain)], { frame }, { window: W })));
  });

  /**
   * WHY (city look exploration 2026-11-15, direction B): the tower rule
   * needs the building's height, which only `buildCity` knows; a height
   * that never arrived would draw every building from the plain list and no
   * palette test would notice. And one building stays one colour: a podium
   * and its tower, parts of one outline, draw from the list the TALLEST part
   * selects, as a cathedral's parts share one tone.
   */
  describe("the tower rule", () => {
    const scheme = {
      ...DEFAULT_CITY_COLOUR_SCHEME,
      walls: [0x111111],
      towerWalls: [0x222222],
      towerFromM: 40,
    };
    const walls = (city: ReturnType<typeof buildCity>): Set<string> => {
      const all = triples(city);
      const flat = new Set(FLAT_ROOF_TONES.map(key));
      return new Set([...all].filter((t) => !flat.has(t)));
    };

    it("draws a tall building from the tower list and a low one from the walls", () => {
      const tall = buildCity(
        [house(9, { building: "yes", height: "60" })],
        { frame },
        { window: W, colours: scheme },
      );
      const low = buildCity(
        [house(9, { building: "yes", height: "12" })],
        { frame },
        { window: W, colours: scheme },
      );
      expect(walls(tall)).toEqual(new Set([key(0x222222)]));
      expect(walls(low)).toEqual(new Set([key(0x111111)]));
    });

    it("reads a height derived from building:levels", () => {
      const city = buildCity(
        [house(9, { building: "yes", "building:levels": "15" })],
        { frame },
        { window: W, colours: scheme },
      );
      expect(walls(city)).toEqual(new Set([key(0x222222)]));
    });

    it("gives every part of one outline the list its tallest part selects", () => {
      const parent = house(1, { building: "office" });
      const half = (
        id: number,
        height: string,
        west: number,
        east: number,
      ) => ({
        type: "way" as const,
        id,
        tags: { "building:part": "yes", height },
        geometry: [
          { lat: 50.9413, lng: west },
          { lat: 50.9413, lng: east },
          { lat: 50.9418, lng: east },
          { lat: 50.9418, lng: west },
          { lat: 50.9413, lng: west },
        ],
      });
      const city = buildCity(
        [parent, half(2, "15", 6.9583, 6.9588), half(3, "90", 6.9588, 6.9593)],
        { frame },
        { window: W, colours: scheme },
      );
      expect(
        city.volumes.filter((v) => v.parentFeature === "way/1"),
      ).toHaveLength(2);
      expect(walls(city)).toEqual(new Set([key(0x222222)]));
    });
  });
});

/**
 * WHY: the corpus is what the look is judged on. Heidelberg's roof-tagged
 * buildings are the ones V2's clay roofscape was chosen on; each must take a
 * palette roof unless a mapper coloured it, and no class colour may survive
 * anywhere in the default city.
 */
describe("Heidelberg under the seeded palette", () => {
  // The Osm corpus extract (src/testdata/sites), not the city-look lab's.
  const site = CORPUS_SITES.find((s) => s.id === "heidelberg-altstadt");
  if (site === undefined) throw new Error("heidelberg-altstadt not in corpus");
  const features = parseOverpassJson(loadSite(site.id).payload).features;
  const ground = { frame: enuFrameAt(site.position) };
  // INVENTED ROOFS OFF for the pinned table below: it is about the roofs the
  // map tags, measured before invented roofs existed. The invented ones are
  // checked on their own at the end of this block.
  const city = buildCity(features, ground, {
    window: loadSite(site.id).bbox,
    inventedRoofs: false,
  });
  const tagsByKey = new Map(features.map((f) => [featureKey(f), f.tags]));

  /**
   * The seeded roof of every colourless roof-tagged volume, written out:
   * deriving "drawn pitched" in the test copied `drawsPitchedRoof`'s
   * predicate, so the test agreed with the code by construction. Measured
   * from the build (2026-11-09); the flat greys are the three volumes the
   * ladder drew as a flat lid. A change here changes what every viewer sees,
   * so make it on purpose.
   */
  const EXPECTED_ROOF: Readonly<Record<string, number>> = {
    "way/1186132976": 0x86604f,
    "way/1186685291": 0x7f6a60,
    "way/1186937591": 0x6b625e,
    "way/1186937594": 0x7f6a60,
    "way/171041984": 0x8c6152,
    "way/171691889": 0x5c5a5c,
    "way/171691898": 0x6b625e,
    "way/171691908": 0x7f6a60,
    "way/173307427": 0x96705f,
    "way/173307431": 0x7a7772,
    "way/179552475": 0x7c5a4e,
    "way/179632696": 0x7c5a4e,
    "way/179632697": 0x6b625e,
    "way/179632701": 0x8c6152,
    "way/180070497": 0x5c5a5c,
    "way/180108327": 0x7c5a4e,
    "way/180108329": 0x86604f,
    "way/194261904": 0x86604f,
    "way/247081690": 0x7f6a60,
    "way/247081694": 0x7c5a4e,
    "way/247081696": 0x7f6a60,
    "way/247081699": 0x7c5a4e,
    "way/247081700": 0x96705f,
    "way/247521016": 0x7f6a60,
    "way/247521018": 0x96705f,
    "way/247521026": 0x7f6a60,
    "way/247521032": 0x7f6a60,
    "way/247521039": 0x8c6152,
    "way/247521041": 0x7f6a60,
    "way/247521047": 0x6b625e,
    "way/247521048": 0x86604f,
    "way/247521050": 0x8c6152,
    "way/247521051": 0x86604f,
    "way/247530220": 0x6b625e,
    "way/247530235": 0x96705f,
    "way/247530242": 0x7c5a4e,
    "way/247530258": 0x7f6a60,
    "way/247530267": 0x7f6a60,
    "way/247530268": 0x5c5a5c,
    "way/247530277": 0x5c5a5c,
    "way/247530879": 0x96705f,
    "way/247844774": 0x96705f,
    "way/247844780": 0x86604f,
    "way/249335947": 0x86604f,
    "way/249335949": 0x7c5a4e,
    "way/249335950": 0x6b625e,
    "way/249335951": 0x96705f,
    "way/249335953": 0x7c5a4e,
    "way/249335959": 0x96705f,
    "way/249335960": 0x86604f,
    "way/312573949": 0x8c6152,
    "way/312575197": 0x96705f,
    "way/312575198": 0x6b625e,
    "way/32200572": 0x96705f,
    "way/402203251": 0x5c5a5c,
    "way/402203255": 0x7f6a60,
    "way/402203257": 0x8c6152,
    "way/402203261": 0x7f6a60,
    "way/402203265": 0x6b625e,
    "way/402203267": 0x5c5a5c,
    "way/402203270": 0x8c6152,
    "way/432183120": 0x8c6152,
    "way/436749608": 0x7f6a60,
    "way/575939606": 0x8a8782,
    "way/91529284": 0x7a7772,
    "way/92139230": 0x8c6152,
    "way/92139255": 0x7c5a4e,
    "way/92139269": 0x86604f,
    "way/95012506": 0x86604f,
  };
  const FLAT_LID = new Set(["way/173307431", "way/575939606", "way/91529284"]);

  /**
   * Whether the chunks carry `roof` (linear) at this volume's first roof
   * vertex, found by its position. True for a volume with no roof vertices.
   */
  const roofCarried = (
    volume: (typeof city.volumes)[number],
    roof: number,
  ): boolean => {
    const r = volume.roofVertexRanges[0];
    if (r === undefined || r.end <= r.start) return true;
    const p = volume.mesh.positions;
    const at = [p[r.start * 3], p[r.start * 3 + 1], p[r.start * 3 + 2]];
    const want = linearUnpacked(roof);
    return city.buildings.some((chunk) => {
      const q = chunk.mesh.positions;
      const c = chunk.colors ?? [];
      for (let i = 0; i < q.length; i += 3) {
        if (
          q[i] === at[0] &&
          q[i + 1] === at[1] &&
          q[i + 2] === at[2] &&
          c[i] === want[0] &&
          c[i + 1] === want[1] &&
          c[i + 2] === want[2]
        )
          return true;
      }
      return false;
    });
  };

  it("roofs every roof-tagged building from the palette unless it is colour-tagged", () => {
    let pitched = 0;
    let tagged = 0;
    let palette = 0;
    let flatLid = 0;
    for (const volume of city.volumes) {
      if (volume.heights.roofShape === "flat") continue;
      pitched += 1;
      const tags = tagsByKey.get(volume.feature) ?? {};
      const outlineTags =
        volume.parentFeature === undefined
          ? undefined
          : tagsByKey.get(volume.parentFeature);
      const colourTags = [tags, outlineTags].map((t) => t?.["roof:colour"]);
      if (colourTags.some((c) => parseOsmColour(c) !== undefined)) {
        tagged += 1;
        continue;
      }
      const roof = EXPECTED_ROOF[volume.feature];
      expect(roof, `${volume.feature} has an expected roof`).toBeDefined();
      if (roof === undefined) continue;
      const flat = FLAT_LID.has(volume.feature);
      expect(flat ? FLAT_ROOF_TONES : PITCHED_ROOF_TONES).toContain(roof);
      if (flat) flatLid += 1;
      // The roof vertices carry it.
      expect(roofCarried(volume, roof), `${volume.feature} roof`).toBe(true);
      palette += 1;
    }
    // Counted in VOLUMES (parts count singly): 150 pitched volumes of 93
    // buildings; 81 volumes (24 buildings) carry a roof:colour, 69 volumes
    // (69 buildings) take the palette (2026-11-08); 3 of those 69 the ladder
    // drew as a flat lid, so they take a flat grey.
    expect({ pitched, tagged, palette, flatLid }).toEqual({
      pitched: 150,
      tagged: 81,
      palette: 69,
      flatLid: 3,
    });
  });

  /**
   * Every colour drawn at each position of `chunks`: a gable's apex and the
   * top of a wall share positions with roof vertices and carry the wall
   * colour, so one position can hold several.
   */
  const coloursByPosition = (
    chunks: ReturnType<typeof buildCity>["buildings"],
  ): Map<string, Set<string>> => {
    const coloursAt = new Map<string, Set<string>>();
    for (const chunk of chunks) {
      const q = chunk.mesh.positions;
      const c = chunk.colors ?? [];
      for (let i = 0; i < q.length; i += 3) {
        const k = `${q[i]},${q[i + 1]},${q[i + 2]}`;
        const set = coloursAt.get(k) ?? new Set<string>();
        set.add(`${c[i]},${c[i + 1]},${c[i + 2]}`);
        coloursAt.set(k, set);
      }
    }
    return coloursAt;
  };

  /** The position of a volume's highest roof vertex, as `x,y,z`. */
  const highestRoofVertex = (volume: (typeof city.volumes)[number]): string => {
    const r = volume.roofVertexRanges[0] ?? { start: 0, end: 0 };
    const p = volume.mesh.positions;
    let at = r.start * 3;
    for (let v = r.start; v < r.end; v++) {
      if ((p[v * 3 + 1] as number) > (p[at + 1] as number)) at = v * 3;
    }
    return `${p[at]},${p[at + 1]},${p[at + 2]}`;
  };

  it("paints every invented roof in a pitched palette tone", () => {
    // Why: an invented roof is drawn by the skeleton, so the city must colour
    // its surfaces as a pitched roof (not as wall or flat lid); a roof
    // painted in the wall colour reads as a grey box from above.
    const roofed = buildCity(features, ground, {
      window: loadSite(site.id).bbox,
    });
    const tones = new Set(
      PITCHED_ROOF_TONES.map((rgb) => linearUnpacked(rgb).join(",")),
    );
    const coloursAt = coloursByPosition(roofed.buildings);
    const invented = roofed.volumes.filter((v) => v.roofIsInvented);
    expect(invented.length).toBeGreaterThan(100);
    let palette = 0;
    for (const volume of invented) {
      const r = volume.roofVertexRanges[0];
      expect(r !== undefined && r.end > r.start).toBe(true);
      // A `roof:colour` is no keep reason (only shape, height and levels
      // are), so a colour-tagged roof can be invented: it keeps its colour.
      const tagged = parseOsmColour(
        tagsByKey.get(volume.feature)?.["roof:colour"],
      );
      const drawn = [...(coloursAt.get(highestRoofVertex(volume)) ?? [])];
      const want =
        tagged === undefined
          ? drawn.some((c) => tones.has(c))
          : drawn.includes(linearUnpacked(tagged).join(","));
      if (tagged === undefined) palette += 1;
      expect(want, volume.feature).toBe(true);
    }
    expect(palette).toBeGreaterThan(100);
  });

  it("gives the AR shell one value per vertex with invented roofs on", () => {
    // Why: the AR shell reads height01 and featureRand per vertex. Invented
    // roofs add vertices (soffits, gables) to many volumes; an attribute
    // sized from anything but the merged vertex count shifts every later
    // building's glow and pulse, which renders without an error.
    const roofed = buildCity(features, ground, {
      window: loadSite(site.id).bbox,
    });
    expect(roofed.volumes.some((v) => v.roofIsInvented)).toBe(true);
    for (const chunk of roofed.buildings) {
      const vertices = chunk.mesh.positions.length / 3;
      expect(chunk.height01?.length).toBe(vertices);
      expect(chunk.featureRand?.length).toBe(vertices);
      expect(chunk.colors?.length).toBe(vertices * 3);
      for (const h of chunk.height01 ?? []) {
        expect(h >= 0 && h <= 1).toBe(true);
      }
    }
  });

  it("draws no class colour that the palette, a tag or a barrier did not give", () => {
    const allowed = new Set<string>(
      allPaletteColours().map((rgb) => linearUnpacked(rgb).join(",")),
    );
    for (const f of features) {
      for (const tag of ["building:colour", "roof:colour"]) {
        const rgb = parseOsmColour(f.tags[tag]);
        if (rgb !== undefined) allowed.add(linearUnpacked(rgb).join(","));
      }
      if (f.tags.barrier !== undefined) {
        allowed.add(linearUnpacked(barrierColour(f.tags)).join(","));
      }
    }
    // The town's one fountain mapped as an area shows its water.
    const water = linearUnpacked(
      DEFAULT_CITY_COLOUR_SCHEME.landUse.get("water")!,
    ).join(",");
    allowed.add(water);
    const stray: string[] = [];
    const seen = new Set<string>();
    for (const chunk of city.buildings) {
      const c = chunk.colors ?? [];
      for (let i = 0; i < c.length; i += 3) {
        const k = `${c[i]},${c[i + 1]},${c[i + 2]}`;
        if (!allowed.has(k)) stray.push(k);
        seen.add(k);
      }
    }
    expect(new Set(stray)).toEqual(new Set());
    expect(seen.has(water)).toBe(true);
  });
});

// WHY: the window bounds every road, tint and piece of furniture the city
// builds, so a build without one must refuse rather than run unbounded.
describe("buildCity with kept buildings", () => {
  const heights = { frame, groundHeightM: () => 3 };
  const road = (width: string): OsmFeature => ({
    type: "way",
    id: 9,
    tags: { highway: "residential", width },
    geometry: [
      frame.toLatLng({ x: 0, y: -30 }),
      frame.toLatLng({ x: 90, y: -30 }),
    ],
  });
  const options = { window: W, roads: true } as const;

  it("gives the city a build without them gives, also when all else changed", () => {
    // WHY: a caller builds one cell again when more of its bridges is known.
    // The houses take half of that time and do not change; what is kept of
    // them must never show, whatever else of the city is different.
    const kept = new KeptBuildings();
    const first = [outline("red"), tower(), road("4")];
    expect(
      buildCity(first, heights, { ...options, keptBuildings: kept }),
    ).toEqual(buildCity(first, heights, options));

    const then = [outline("red"), tower(), WALL, road("8")];
    const skip = (key: OsmFeatureKey) => key === "way/2";
    expect(
      buildCity(then, heights, { ...options, skip, keptBuildings: kept }),
    ).toEqual(buildCity(then, heights, { ...options, skip }));
  });

  it("builds them once", () => {
    // WHY: kept and still built, they would cost memory and save nothing.
    let asked = 0;
    const counting = { frame, groundHeightM: () => ((asked += 1), 3) };
    const kept = new KeptBuildings();
    const houses = [outline("red")];
    buildCity(houses, counting, { window: W, keptBuildings: kept });
    const once = asked;
    expect(once).toBeGreaterThan(0);
    buildCity(houses, counting, { window: W, keptBuildings: kept });
    expect(asked).toBe(once);
  });
});

describe("buildCity, window", () => {
  it("refuses to build without a window", () => {
    expect(() => buildCity([TREE], { frame }, {} as never)).toThrow(RangeError);
    expect(() => buildCity([TREE], { frame }, undefined as never)).toThrow();
  });
});

describe("buildCity, street furniture", () => {
  // WHY THIS MATTERS. The city builds the furniture its consumers draw: all
  // four kinds by default (the globe and the harness have no POI layer), only
  // the kinds asked for (OsmDemo's POI layer already draws benches and bins),
  // none for an empty list (the globe, which draws none), and within withinM
  // like every other object.
  const lamp: OsmFeature = {
    type: "node",
    id: 40,
    tags: { highway: "street_lamp" },
    position: { lat: 50.9414, lng: 6.9584 },
  };
  const bench: OsmFeature = {
    type: "node",
    id: 41,
    tags: { amenity: "bench" },
    position: { lat: 50.9415, lng: 6.9585 },
  };
  const far: OsmFeature = {
    type: "node",
    id: 42,
    tags: { barrier: "bollard" },
    position: { lat: 50.98, lng: 6.9583 },
  };

  it("builds every kind by default", () => {
    const city = buildCity([lamp, bench, far, TREE], { frame }, { window: W });
    expect(city.furniture.map((f) => f.kind)).toEqual([
      "lamp",
      "bench",
      "bollard",
    ]);
  });

  it("builds only the kinds asked for, and none for an empty list", () => {
    const some = buildCity(
      [lamp, bench],
      { frame },
      {
        window: W,
        furniture: ["lamp", "bollard"],
      },
    );
    expect(some.furniture.map((f) => f.key)).toEqual(["node/40"]);
    const none = buildCity(
      [lamp, bench],
      { frame },
      {
        window: W,
        furniture: [],
      },
    );
    expect(none.furniture).toEqual([]);
  });

  it("keeps it within withinM", () => {
    const city = buildCity(
      [lamp, far],
      { frame },
      {
        window: W,
        withinM: 500,
      },
    );
    expect(city.furniture.map((f) => f.key)).toEqual(["node/40"]);
  });

  it("leaves the buildings, trees and roads unchanged", () => {
    const features = [...[lamp, bench, far], TREE, WALL, tower()];
    const withIt = buildCity(features, { frame }, { window: W, roads: true });
    const without = buildCity(
      features,
      { frame },
      {
        window: W,
        roads: true,
        furniture: [],
      },
    );
    expect(withIt.buildings).toEqual(without.buildings);
    expect(withIt.trees).toEqual(without.trees);
    expect(withIt.roads).toEqual(without.roads);
    expect(withIt.barriers).toEqual(without.barriers);
  });
});

// WHY THIS MATTERS. A consumer that builds its city one map cell at a time
// receives the same street from several downloads. `skip` is how a cell
// leaves out what an earlier cell draws, while its builders still see every
// feature, so a crossing lies on a road and a tower keeps its colour although
// another cell draws them. An item that leaks into a buffer, a count or a list
// is drawn twice and flickers; one that is lost leaves a hole.
describe("buildCity with skip", () => {
  const enu = (x: number, y: number) => frame.toLatLng({ x, y });
  const way = (
    id: number,
    tags: Record<string, string>,
    ...points: readonly (readonly [number, number])[]
  ): OsmFeature => ({
    type: "way",
    id,
    tags,
    geometry: points.map(([x, y]) => enu(x, y)),
  });
  const block = (
    id: number,
    tags: Record<string, string>,
    x: number,
    y: number,
    w: number,
    h: number,
  ): OsmFeature =>
    way(id, tags, [x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]);
  const node = (
    id: number,
    tags: Record<string, string>,
    x: number,
    y: number,
  ): OsmFeature => ({ type: "node", id, tags, position: enu(x, y) });
  const skipping = (...keys: string[]) => {
    const set = new Set(keys);
    return (key: OsmFeatureKey) => set.has(key);
  };

  /** One of everything the city draws, all heights tagged, then all again. */
  const oneOfEach = (id: number, y: number): OsmFeature[] => [
    block(id, { building: "yes", height: "9" }, 0, y, 10, 10),
    way(id + 1, { barrier: "wall" }, [20, y], [30, y]),
    way(id + 2, { highway: "residential" }, [40, y], [80, y]),
    way(
      id + 3,
      { highway: "footway", footway: "crossing", crossing: "zebra" },
      [60, y - 4],
      [60, y + 4],
    ),
    block(id + 4, { highway: "pedestrian", area: "yes" }, 90, y, 20, 20),
    node(id + 5, { natural: "tree" }, 0, y - 5),
    node(id + 6, { highway: "street_lamp" }, 5, y - 5),
  ];
  // A few streets, not the wide window above: the raster grows with it, and
  // everything here lies within it.
  const window = { south: 50.94, west: 6.957, north: 50.946, east: 6.963 };
  const options = { window, roads: true, groundTint: true } as const;

  it("leaves a skipped key out of every buffer, count and list", () => {
    const kept = oneOfEach(100, 0);
    const skipped = oneOfEach(200, 100);
    const both = [...kept, ...skipped];
    const { knownVolumes, knownBarriers, groundTint, ...drawn } = buildCity(
      both,
      { frame },
      { ...options, skip: skipping(...skipped.map(featureKey)) },
    );
    const {
      knownVolumes: _known,
      knownBarriers: _walls,
      groundTint: _tint,
      ...alone
    } = buildCity(kept, { frame }, options);
    // Far apart on flat ground, so what is left is the city of the others.
    expect(drawn).toEqual(alone);
    expect(drawn.volumes).toHaveLength(1);
    // The road, and the crossing's own footway.
    expect(drawn.roadCount).toBe(2);
    expect(drawn.pedestrianAreaCount).toBe(1);
    expect(drawn.zebraStripeCount).toBeGreaterThan(0);
    // What is known, and the ground under it all, does not depend on skip.
    expect(knownVolumes.map((v) => v.feature)).toEqual(["way/100", "way/200"]);
    expect(knownBarriers).toHaveLength(2 * drawn.barriers.length);
    expect(groundTint).toEqual(buildCity(both, { frame }, options).groundTint);
  });

  // A map built one cell at a time paints its ground apart from the cells, over
  // all of them at once. It has to be the very paint one build would lay.
  it("paints the same ground alone as with the city", () => {
    const field = block(
      900,
      { landuse: "farmland", building: "yes" },
      0,
      200,
      80,
      80,
    );
    const features = [...oneOfEach(100, 0), field];
    const scheme = DEFAULT_CITY_COLOUR_SCHEME;
    const other = { ...scheme, ground: 0x102030 };
    for (const look of [
      {},
      { colours: other },
      { looks: [other, scheme] },
      { parcels: false },
      { builtUpGround: true },
    ]) {
      const alone = buildCityGroundTint(
        features,
        { frame },
        {
          window,
          ...look,
        },
      );
      expect(alone.classes.some((texel) => texel !== 0)).toBe(true);
      expect(alone).toEqual(
        buildCity(features, { frame }, { ...options, ...look }).groundTint,
      );
    }
    // The same refusals, too: a caller that forgets the window learns it here.
    expect(() =>
      buildCityGroundTint(features, { frame }, {} as { window: typeof window }),
    ).toThrow(RangeError);
    expect(() =>
      buildCityGroundTint(features, { frame }, { window, looks: [] }),
    ).toThrow(RangeError);
  });

  it("is the same city as without the option when nothing is skipped", () => {
    const features = [...oneOfEach(100, 0), outline("#cc2200"), tower()];
    const plain = buildCity(features, { frame }, options);
    expect(
      buildCity(features, { frame }, { ...options, skip: () => false }),
    ).toEqual(plain);
    expect(plain.knownVolumes).toEqual(plain.volumes);
  });

  it("draws a part whose outline is skipped, and an outline whose part is", () => {
    // The part fills half of its outline, so both are drawn.
    const hall = block(1, { building: "hall", height: "9" }, 0, 0, 40, 20);
    const half = block(
      2,
      { "building:part": "yes", height: "20" },
      0,
      0,
      20,
      20,
    );
    const drawn = (...skip: string[]) =>
      buildCity(
        [hall, half],
        { frame },
        { window: W, skip: skipping(...skip) },
      ).volumes.map((v) => v.feature);
    expect(drawn()).toEqual(["way/1", "way/2"]);
    expect(drawn("way/1")).toEqual(["way/2"]);
    expect(drawn("way/2")).toEqual(["way/1"]);
  });

  it("colours a part by its skipped outline", () => {
    const city = buildCity(
      [outline("#cc2200"), tower()],
      { frame },
      { window: W, skip: skipping("way/1") },
    );
    expect(colours(city)).toEqual(linearUnpacked(0xcc2200));
  });

  it("paints a crossing on the surface of a road that is skipped", () => {
    // The road is a chord between its two ends, far above the hollow's floor.
    const ground = {
      frame,
      groundHeightM: (p: { lat: number; lng: number }) =>
        (frame.toEnu(p).x / 10) ** 2,
    };
    const road = way(41, { highway: "residential" }, [-50, 0], [50, 0]);
    const byWay = way(
      42,
      { highway: "footway", footway: "crossing", crossing: "zebra" },
      [0, -2],
      [0, 2],
    );
    const bentRoad = way(
      43,
      { highway: "residential" },
      [-50, 60],
      [0, 60],
      [50, 60],
    );
    const byNode = node(44, { highway: "crossing", crossing: "zebra" }, 0, 60);
    const features = [road, byWay, bentRoad, byNode];
    const positions = (skip: string[]) =>
      buildCity(features, ground, {
        window: W,
        roads: true,
        skip: skipping(...skip),
      }).roads.flatMap((c) => [...c.mesh.positions]);
    const paint = positions(["way/41", "way/43"]);
    expect(paint.length).toBeGreaterThan(0);
    const ups = paint.filter((_, i) => i % 3 === 1);
    // Way 42 lies on the chord at 25 m, node 44 on its road's own vertex.
    expect(ups.filter((up) => up > 25)).not.toHaveLength(0);
    // Each crossing is exactly where it lies with its road drawn.
    const withRoads = new Set(
      positions([]).map((_, i, all) =>
        i % 3 === 0 ? all.slice(i, i + 3).join(",") : "",
      ),
    );
    for (let i = 0; i < paint.length; i += 3) {
      expect(withRoads.has(paint.slice(i, i + 3).join(","))).toBe(true);
    }
    // The crossing's own key decides, not its road's.
    expect(positions(["way/41", "way/42", "way/43", "node/44"])).toEqual([]);
  });

  it("picks a building's tower tone from all its volumes, skipped ones too", () => {
    const scheme = {
      ...DEFAULT_CITY_COLOUR_SCHEME,
      walls: [0x111111],
      towerWalls: [0x222222],
      towerFromM: 40,
    };
    const features = [
      block(1, { building: "office" }, 0, 0, 40, 20),
      block(2, { "building:part": "yes", height: "15" }, 0, 0, 20, 20),
      block(3, { "building:part": "yes", height: "90" }, 20, 0, 20, 20),
    ];
    const city = buildCity(
      features,
      { frame },
      { window: W, colours: scheme, skip: skipping("way/3") },
    );
    expect(city.volumes.map((v) => v.feature)).toEqual(["way/2"]);
    expect(colours(city)).toEqual(linearUnpacked(0x222222));
  });

  it("hands out the known volumes within withinM, skipped ones included", () => {
    const features = [
      block(1, { building: "yes", height: "9" }, 0, 0, 10, 10),
      block(2, { building: "yes", height: "9" }, 20, 0, 10, 10),
      block(3, { building: "yes", height: "9" }, 900, 0, 10, 10),
    ];
    const city = buildCity(
      features,
      { frame },
      { window: W, withinM: 500, skip: skipping("way/1") },
    );
    expect(city.volumes.map((v) => v.feature)).toEqual(["way/2"]);
    expect(city.knownVolumes.map((v) => v.feature)).toEqual(["way/1", "way/2"]);
  });
});
