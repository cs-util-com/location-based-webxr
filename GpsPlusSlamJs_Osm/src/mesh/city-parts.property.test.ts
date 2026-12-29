import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  featureKey,
  type OsmFeature,
  type OsmFeatureKey,
} from "../model/osm-feature.js";
import { buildCity, type City } from "./city.js";
import { DEFAULT_CITY_COLOUR_SCHEME } from "./colour-scheme.js";
import { enuFrameAt, type EnuPoint } from "./enu.js";
import { roadColour } from "./feature-colours.js";
import { ROOFSCAPE_DEFAULTS } from "./roofscape-rules.js";

/**
 * A city built one map cell at a time against one build of everything.
 *
 * WHY THIS FILE MATTERS. A map arrives in cells whose downloads overlap, and
 * a consumer may build each cell once, with `skip` leaving out what an earlier
 * cell draws. That is only sound if the cells together are the city: nothing
 * missing, nothing twice, and a difference from the one build only where the
 * cell that draws a thing could not see what surrounds it, which is at the
 * edge of its box. These properties pin both halves, so a builder that starts
 * to read further than it does today fails here and not as a hole in a street.
 *
 * The cells are boxes; a cell holds every way that touches its box, with its
 * whole geometry, and every node in it, as a bounding-box query answers.
 */

/** A synthetic place: nothing here depends on where on Earth it is. */
const ORIGIN = { lat: 47, lng: 8 };
const frame = enuFrameAt(ORIGIN);
/** One window for every build, wider than any generated feature. */
const WINDOW = { south: 46.98, west: 7.97, north: 47.02, east: 8.03 };
/** Curved ground, so a road's chord and the ground beside it part. */
const ground = {
  frame,
  groundHeightM: (p: { lat: number; lng: number }): number => {
    const { x, y } = frame.toEnu(p);
    return 100 + 8 * Math.sin(x / 40) + 5 * Math.cos(y / 30);
  },
};

/**
 * How far an earlier cell's missing surroundings reach into its box. An
 * invented height or roof reads the buildings within `priorRadiusM`, centre to
 * centre; the rest is for the buildings' own size. (A house above 14 m without
 * a mapped roof looks up to `wideRadiusM` far; none is generated here.)
 */
const PRIOR_REACH_M = ROOFSCAPE_DEFAULTS.priorRadiusM + 50;

interface Box {
  readonly west: number;
  readonly east: number;
  readonly south: number;
  readonly north: number;
}
type Point = readonly [number, number];

// --- generated cities -----------------------------------------------------

let nextId = 1;
const way = (tags: Record<string, string>, points: readonly Point[]) =>
  ({
    type: "way",
    id: nextId++,
    tags,
    geometry: points.map(([x, y]) => frame.toLatLng({ x, y })),
  }) satisfies OsmFeature;
const node = (tags: Record<string, string>, [x, y]: Point) =>
  ({
    type: "node",
    id: nextId++,
    tags,
    position: frame.toLatLng({ x, y }),
  }) satisfies OsmFeature;
const rect = (x: number, y: number, w: number, h: number): Point[] => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
  [x, y],
];

type Tags = Record<string, string>;

const CROSSING = {
  highway: "footway",
  footway: "crossing",
  crossing: "zebra",
};

/**
 * How far a tram runs beside the middle line of its street. A cell holds a way
 * by that line, so one that holds the tram can miss the street by so much.
 */
const STREET_ASIDE_M = 1;

/**
 * What a distance loses on its way through degrees and back, metres. A thing
 * that lies exactly on the edge of a cell comes out a few billionths of a
 * metre to either side of it, so a bound allows for a thousandth of a
 * millimetre and for nothing a builder could read.
 */
const ROUNDING_M = 1e-6;

/** What a slot of 44 x 40 m can hold, built around its centre. */
const BUILDERS = {
  // A row of three, walls shared.
  houses: (x: number, y: number, tags: Tags) =>
    [-12, -4, 4].map((dx) =>
      way({ building: "house", ...tags }, rect(x + dx, y - 5, 8, 10)),
    ),
  // Two parts fill the outline.
  parted: (x: number, y: number) => [
    way({ building: "yes" }, rect(x - 18, y - 8, 36, 16)),
    way({ "building:part": "yes", height: "8" }, rect(x - 18, y - 8, 18, 16)),
    way({ "building:part": "yes", height: "20" }, rect(x, y - 8, 18, 16)),
  ],
  "half-parted": (x: number, y: number) => [
    way({ building: "yes", height: "9" }, rect(x - 18, y - 8, 36, 16)),
    way({ "building:part": "yes", height: "20" }, rect(x, y - 8, 18, 16)),
  ],
  // With a gate to the west of its middle.
  wall: (x: number, y: number) => [
    way({ barrier: "wall" }, [
      [x - 18, y],
      [x - 10, y],
      [x + 18, y],
    ]),
    node({ barrier: "gate" }, [x - 10, y]),
  ],
  "zebra way": (x: number, y: number) => [
    way({ highway: "residential" }, [
      [x - 20, y],
      [x + 20, y],
    ]),
    way(CROSSING, [
      [x + 8, y - 4],
      [x + 8, y + 4],
    ]),
  ],
  "zebra node": (x: number, y: number) => [
    way({ highway: "residential" }, [
      [x - 20, y],
      [x + 8, y],
      [x + 20, y],
    ]),
    node({ highway: "crossing", crossing: "zebra" }, [x + 8, y]),
  ],
  // With a road over its eastern half only.
  square: (x: number, y: number) => [
    way({ highway: "pedestrian", area: "yes" }, rect(x - 18, y - 12, 36, 24)),
    way({ highway: "residential" }, [
      [x + 12, y - 16],
      [x + 12, y + 16],
    ]),
  ],
  // Its street is there on its eastern half only.
  "tram in a street": (x: number, y: number) => [
    way({ railway: "tram" }, [
      [x - 18, y],
      [x + 18, y],
    ]),
    way({ highway: "residential" }, [
      [x + 2, y - STREET_ASIDE_M],
      [x + 20, y - STREET_ASIDE_M],
    ]),
  ],
  tree: (x: number, y: number) => [node({ natural: "tree" }, [x, y])],
  lamp: (x: number, y: number) => [node({ highway: "street_lamp" }, [x, y])],
} satisfies Record<string, (x: number, y: number, tags: Tags) => OsmFeature[]>;

type Kind = keyof typeof BUILDERS;
const KINDS = Object.keys(BUILDERS) as Kind[];

interface Slot {
  readonly column: number;
  readonly row: number;
  readonly kind: Kind;
  readonly roof: string | undefined;
  readonly height: string | undefined;
}

const featuresOf = ({ column, row, kind, roof, height }: Slot): OsmFeature[] =>
  BUILDERS[kind](column * 44, row * 40, {
    ...(roof === undefined ? {} : { "roof:shape": roof }),
    ...(height === undefined ? {} : { height }),
  });

/** Up to 60 slots over about 1,100 x 160 m, one thing in each. */
const cityArb = fc
  .uniqueArray(
    fc.record({
      column: fc.integer({ min: -12, max: 12 }),
      row: fc.integer({ min: -2, max: 1 }),
      kind: fc.constantFrom(...KINDS, "houses" as const, "houses" as const),
      roof: fc.constantFrom(undefined, undefined, "flat", "gabled"),
      height: fc.constantFrom(undefined, undefined, "5", "13"),
    }),
    {
      selector: (slot) => `${slot.column},${slot.row}`,
      minLength: 5,
      maxLength: 60,
    },
  )
  // Ids from 1 in every city, or a replayed counterexample is another city: the
  // ids pick the invented roofs.
  .map((slots) => {
    nextId = 1;
    return slots.flatMap(featuresOf);
  });

const FAR = 2000;
/**
 * Two or three boxes that cover every city and overlap by up to 200 m, in any
 * order. Their outer edges are far away, so the only edges near a feature are
 * those another cell continues.
 */
const cellsArb: fc.Arbitrary<Box[]> = fc
  .record({
    seam: fc.integer({ min: -450, max: 450 }),
    overlap: fc.integer({ min: 0, max: 200 }),
    top: fc.option(fc.integer({ min: -60, max: 60 })),
  })
  .chain(({ seam, overlap, top }) => {
    const west = { west: -FAR, east: seam + overlap, south: -FAR, north: FAR };
    const east = { west: seam, east: FAR, south: -FAR, north: FAR };
    const boxes =
      top === null
        ? [west, east]
        : [west, { ...east, south: top }, { ...east, north: top + overlap }];
    return fc.shuffledSubarray(boxes, { minLength: boxes.length });
  });

// --- cells ------------------------------------------------------------------

const pointsOf = (feature: OsmFeature): EnuPoint[] =>
  feature.type === "node"
    ? [frame.toEnu(feature.position)]
    : feature.type === "way"
      ? feature.geometry.map((p) => frame.toEnu(p))
      : [];

/** Whether the segment touches the box (clipped to each of its slabs). */
function segmentTouches(a: EnuPoint, b: EnuPoint, box: Box): boolean {
  let from = 0;
  let to = 1;
  for (const [p, d, min, max] of [
    [a.x, b.x - a.x, box.west, box.east],
    [a.y, b.y - a.y, box.south, box.north],
  ] as const) {
    if (d === 0) {
      if (p < min || p > max) return false;
      continue;
    }
    const t1 = (min - p) / d;
    const t2 = (max - p) / d;
    from = Math.max(from, Math.min(t1, t2));
    to = Math.min(to, Math.max(t1, t2));
  }
  return from <= to;
}

const holds = (box: Box, feature: OsmFeature): boolean => {
  const points = pointsOf(feature);
  return points.some((p, i) => segmentTouches(points[i - 1] ?? p, p, box));
};

/**
 * How deep the feature lies inside the box: the distance from its outermost
 * point to the nearest edge, negative when it reaches outside.
 */
const depthIn = (box: Box, feature: OsmFeature): number =>
  Math.min(
    ...pointsOf(feature).flatMap(({ x, y }) => [
      x - box.west,
      box.east - x,
      y - box.south,
      box.north - y,
    ]),
  );

// --- what a build drew ------------------------------------------------------

const roadTones = new Map(
  [
    ["zebra", DEFAULT_CITY_COLOUR_SCHEME.markings],
    ["area", roadColour({ highway: "pedestrian", area: "yes" })],
    ["rail", DEFAULT_CITY_COLOUR_SCHEME.trackRail],
  ].map(([kind, c]) => [
    [16, 8, 0]
      .map((shift) => Math.fround((((c as number) >> shift) & 0xff) / 255))
      .join(),
    kind as "zebra" | "area" | "rail",
  ]),
);

interface Triangle {
  readonly kind: "ribbon" | "zebra" | "area" | "rail";
  /** Its corners from above, whole millimetres, in a fixed order. */
  readonly plan: string;
  /** Its corners' heights in that order, metres. */
  readonly ups: readonly number[];
  readonly centre: EnuPoint;
}

/** The road chunks' triangles, each with what its colour says it is. */
function roadTriangles(city: City): Triangle[] {
  return city.roads.flatMap((chunk) => {
    const { positions, indices } = chunk.mesh;
    const out: Triangle[] = [];
    for (let t = 0; t < indices.length; t += 3) {
      const corners = [0, 1, 2]
        .map((i) => (indices[t + i] as number) * 3)
        .map((v) => ({
          x: positions[v] as number,
          up: positions[v + 1] as number,
          y: -(positions[v + 2] as number),
        }))
        .sort((a, b) => a.x - b.x || a.y - b.y);
      const first = (indices[t] as number) * 3;
      const tone = [...(chunk.colors ?? []).slice(first, first + 3)].join();
      out.push({
        kind: roadTones.get(tone) ?? "ribbon",
        plan: corners
          .map((c) => `${Math.round(c.x * 1000)},${Math.round(c.y * 1000)}`)
          .join(" "),
        ups: corners.map((c) => c.up),
        centre: {
          x: corners.reduce((s, c) => s + c.x, 0) / 3,
          y: corners.reduce((s, c) => s + c.y, 0) / 3,
        },
      });
    }
    return out;
  });
}

const sorted = (values: readonly string[]): string[] => [...values].sort();
const json = (values: readonly unknown[]): string[] =>
  sorted(values.map((v) => JSON.stringify(v)));

interface Comparison {
  /** Keys the one build draws and no cell does. */
  readonly missing: string[];
  /** Keys that more than one cell draws. */
  readonly twice: string[];
  /** Volumes whose mesh or heights differ, and outlines only a cell draws. */
  readonly otherVolumes: OsmFeatureKey[];
  readonly extraVolumes: OsmFeatureKey[];
  readonly otherBarriers: OsmFeatureKey[];
  /** Zebras and areas at another height. */
  readonly otherHeights: OsmFeatureKey[];
  /** Tracks whose rails lie, or are divided, in another way. */
  readonly otherRails: OsmFeatureKey[];
  /** How deep a feature lies in the box of the cell that draws it. */
  readonly depth: (key: OsmFeatureKey) => number;
}

/** Builds `cells` in order and together, and compares what they draw. */
function compare(features: readonly OsmFeature[], cells: readonly Box[]) {
  const options = { window: WINDOW, roads: true } as const;
  const held = cells.map((box) => features.filter((f) => holds(box, f)));
  const keys = held.map((cell) => new Set(cell.map(featureKey)));
  const merged = new Map(held.flat().map((f) => [featureKey(f), f]));
  const full = buildCity(merged.values(), ground, options);
  const parts = held.map((cell, i) =>
    buildCity(cell, ground, {
      ...options,
      skip: (key) => keys.slice(0, i).some((earlier) => earlier.has(key)),
    }),
  );
  const depth = (key: OsmFeatureKey): number => {
    const owner = cells[keys.findIndex((k) => k.has(key))];
    const feature = merged.get(key);
    if (owner === undefined || feature === undefined) {
      throw new Error(`no cell holds ${key}`);
    }
    return depthIn(owner, feature);
  };

  const keysOf = (city: City): string[] => [
    ...city.volumes.map((v) => `volume ${v.feature}`),
    ...city.barriers.map((b) => `barrier ${b.feature}`),
    ...city.trees.map((t) => `tree ${t.feature}`),
    ...city.furniture.map((f) => `furniture ${f.key}`),
  ];
  const drawn = parts.flatMap(keysOf);
  const drawnOnce = new Set(drawn);

  const look = <T extends { readonly feature: OsmFeatureKey }>(
    items: readonly T[],
    of: (item: T) => unknown,
  ) => new Map(items.map((item) => [item.feature, JSON.stringify(of(item))]));
  const differing = (
    one: ReadonlyMap<OsmFeatureKey, string>,
    other: ReadonlyMap<OsmFeatureKey, string>,
  ) => [...one].filter(([k, v]) => (other.get(k) ?? v) !== v).map(([k]) => k);
  const volumeLook = (cities: readonly City[]) =>
    look(
      cities.flatMap((c) => c.volumes),
      (v) => [v.heights, v.parentFeature, [...v.mesh.positions]],
    );
  const barrierLook = (cities: readonly City[]) =>
    look(
      cities.flatMap((c) => c.barriers),
      (b) => [b.heightM, [...b.mesh.positions]],
    );
  const fullVolumes = volumeLook([full]);
  const partVolumes = volumeLook(parts);

  const roadsOfFull = roadTriangles(full);
  const roadsOfParts = parts.flatMap(roadTriangles);
  // Zebras and squares lie apart, so a triangle belongs to the nearest one.
  const painted = [...merged.values()].filter(
    (f) => f.tags["crossing"] === "zebra" || f.tags["area"] === "yes",
  );
  const trams = [...merged.values()].filter((f) => f.tags["railway"]);
  const itemAt = (
    p: EnuPoint,
    items: readonly OsmFeature[] = painted,
  ): OsmFeatureKey => {
    const distance = (f: OsmFeature): number => {
      const points = pointsOf(f);
      const xs = points.map((q) => q.x);
      const ys = points.map((q) => q.y);
      return Math.max(
        Math.min(...xs) - p.x,
        p.x - Math.max(...xs),
        Math.min(...ys) - p.y,
        p.y - Math.max(...ys),
      );
    };
    const [nearest] = [...items].sort((a, b) => distance(a) - distance(b));
    if (nearest === undefined) throw new Error("paint without an item");
    return featureKey(nearest);
  };
  const upsByPlan = new Map(
    roadsOfParts.map((t) => [`${t.kind} ${t.plan}`, t.ups.join()]),
  );
  const otherHeights = new Set(
    roadsOfFull
      .filter((t) => t.kind === "zebra" || t.kind === "area")
      .filter((t) => upsByPlan.get(`${t.kind} ${t.plan}`) !== t.ups.join())
      .map((t) => itemAt(t.centre)),
  );

  const railLook = (triangles: readonly Triangle[]) => {
    const byTrack = new Map<OsmFeatureKey, string[]>();
    for (const t of triangles) {
      if (t.kind !== "rail") continue;
      const key = itemAt(t.centre, trams);
      byTrack.set(key, [...(byTrack.get(key) ?? []), JSON.stringify(t)]);
    }
    return new Map([...byTrack].map(([k, all]) => [k, sorted(all).join()]));
  };

  const comparison: Comparison = {
    missing: keysOf(full).filter((k) => !drawnOnce.has(k)),
    twice: drawn.filter((k, i) => drawn.indexOf(k) !== i),
    otherVolumes: differing(fullVolumes, partVolumes),
    extraVolumes: [...partVolumes.keys()].filter((k) => !fullVolumes.has(k)),
    otherBarriers: differing(barrierLook([full]), barrierLook(parts)),
    otherHeights: [...otherHeights],
    otherRails: differing(railLook(roadsOfFull), railLook(roadsOfParts)),
    depth,
  };
  return { full, parts, merged, comparison, roadsOfFull, roadsOfParts };
}

const sum = (cities: readonly City[], of: (city: City) => number): number =>
  cities.reduce((total, city) => total + of(city), 0);

describe("a city built one cell at a time", () => {
  it("draws what one build draws, once, and differs only at a cell's edge", () => {
    fc.assert(
      fc.property(cityArb, cellsArb, (features, cells) => {
        const { full, parts, merged, comparison, roadsOfFull, roadsOfParts } =
          compare(features, cells);
        const { depth } = comparison;
        expect(comparison.missing).toEqual([]);
        expect(comparison.twice).toEqual([]);

        expect(json(parts.flatMap((c) => c.trees))).toEqual(json(full.trees));
        expect(json(parts.flatMap((c) => c.furniture))).toEqual(
          json(full.furniture),
        );
        const ribbons = (triangles: readonly Triangle[]) =>
          json(triangles.filter((t) => t.kind === "ribbon"));
        expect(ribbons(roadsOfParts)).toEqual(ribbons(roadsOfFull));
        // Paint and squares: the same from above, whatever their height.
        const plans = (triangles: readonly Triangle[]) =>
          sorted(
            triangles
              .filter((t) => t.kind !== "rail")
              .map((t) => `${t.kind} ${t.plan}`),
          );
        expect(plans(roadsOfParts)).toEqual(plans(roadsOfFull));
        for (const count of [
          "roadCount",
          "zebraStripeCount",
          "pedestrianAreaCount",
          "trackCount",
        ] as const) {
          expect(sum(parts, (c) => c[count])).toBe(full[count]);
        }

        for (const key of comparison.otherVolumes) {
          expect(depth(key)).toBeLessThan(PRIOR_REACH_M + ROUNDING_M);
        }
        for (const key of comparison.extraVolumes) {
          expect(merged.get(key)?.tags["building"]).toBeDefined();
          expect(depth(key)).toBeLessThan(ROUNDING_M);
        }
        for (const key of comparison.otherBarriers) {
          expect(depth(key)).toBeLessThan(ROUNDING_M);
        }
        for (const key of comparison.otherHeights) {
          expect(depth(key)).toBeLessThan(ROUNDING_M);
        }
        for (const key of comparison.otherRails) {
          expect(depth(key)).toBeLessThan(STREET_ASIDE_M + ROUNDING_M);
        }
      }),
    );
  });

  // The bounds above would hold just as well if the cells never differed, so
  // each kind of difference is shown once, next to a seam at x = 0.
  describe("differs where the property allows it", () => {
    const WEST: Box = { west: -FAR, east: 0, south: -FAR, north: FAR };
    const EAST: Box = { west: 0, east: FAR, south: -FAR, north: FAR };
    const slot = (kind: Slot["kind"], extra: Partial<Slot> = {}): Slot => ({
      column: 0,
      row: 0,
      kind,
      roof: undefined,
      height: undefined,
      ...extra,
    });

    it("draws an outline whose parts lie beyond the edge", () => {
      const outline = way({ building: "yes" }, rect(-10, 0, 30, 10));
      const inside = way(
        { "building:part": "yes", height: "8" },
        rect(-10, 0, 12, 10),
      );
      const beyond = way(
        { "building:part": "yes", height: "8" },
        rect(2, 0, 18, 10),
      );
      const { comparison } = compare([outline, inside, beyond], [WEST, EAST]);
      expect(comparison.extraVolumes).toEqual([featureKey(outline)]);
      expect(comparison.missing).toEqual([]);
    });

    it("tones a podium as a low building when its tower lies beyond the edge", () => {
      const outline = way({ building: "yes" }, rect(-60, 0, 80, 30));
      const podium = way(
        { "building:part": "yes", height: "20" },
        rect(-60, 0, 58, 30),
      );
      const tower = way(
        { "building:part": "yes", height: "150" },
        rect(2, 0, 18, 30),
      );
      // Flat ground: the wall tones are what is compared. One tone per list,
      // so the tower rule alone decides which of the two is drawn.
      const colours = {
        ...DEFAULT_CITY_COLOUR_SCHEME,
        walls: [0xff0000],
        towerWalls: [0x0000ff],
        towerFromM: 100,
      };
      const tones = (features: readonly OsmFeature[], skip: OsmFeature[]) => {
        const skipped = new Set(skip.map(featureKey));
        const city = buildCity(
          features,
          { frame },
          { window: WINDOW, colours, skip: (key) => skipped.has(key) },
        );
        const drawn = new Set<string>();
        for (const { colors = [] } of city.buildings) {
          for (let v = 0; v < colors.length; v += 3) {
            if (colors[v] === 1 && colors[v + 2] === 0) drawn.add("low");
            if (colors[v] === 0 && colors[v + 2] === 1) drawn.add("tower");
          }
        }
        return [...drawn];
      };
      expect(tones([outline, podium, tower], [])).toEqual(["tower"]);
      // The western cell holds outline and podium, the eastern one all but the
      // podium: the same building in two tones.
      expect(holds(WEST, tower)).toBe(false);
      expect(tones([outline, podium], [])).toEqual(["low"]);
      expect(tones([outline, tower], [outline])).toEqual(["tower"]);
    });

    it("leaves a wall whole whose gate lies beyond the edge", () => {
      const features = featuresOf(slot("wall"));
      const [wall] = features as [OsmFeature];
      // The gate is west of the seam, so the eastern cell does not hold it.
      const { comparison } = compare(features, [EAST, WEST]);
      expect(comparison.otherBarriers).toEqual([featureKey(wall)]);
      expect(compare(features, [WEST, EAST]).comparison.otherBarriers).toEqual(
        [],
      );
    });

    it("keeps a square on the ground under a road beyond the edge", () => {
      const features = featuresOf(slot("square"));
      const [square] = features as [OsmFeature];
      const { comparison } = compare(features, [WEST, EAST]);
      expect(comparison.otherHeights).toEqual([featureKey(square)]);
    });

    it("lays a tram on the ground where its street lies beyond the edge", () => {
      const features = featuresOf(slot("tram in a street"));
      const [tram] = features as [OsmFeature];
      const { comparison } = compare(features, [WEST, EAST]);
      expect(comparison.otherRails).toEqual([featureKey(tram)]);
      expect(compare(features, [EAST, WEST]).comparison.otherRails).toEqual([]);
    });

    // Why this test matters: a street exactly on the edge is outside its cell
    // by rounding alone, and the tram then lies deeper than the plain bound.
    it("lays a tram on the ground where its street lies on the edge itself", () => {
      const features = featuresOf(slot("tram in a street", { row: -1 }));
      const [tram] = features as [OsmFeature];
      const edge = -40 - STREET_ASIDE_M;
      const { comparison } = compare(features, [
        { west: -FAR, east: FAR, south: edge, north: FAR },
        { west: -FAR, east: FAR, south: -FAR, north: edge },
      ]);
      expect(comparison.otherRails).toEqual([featureKey(tram)]);
      const depth = comparison.depth(featureKey(tram));
      expect(depth).toBeGreaterThan(STREET_ASIDE_M);
      expect(depth).toBeLessThan(STREET_ASIDE_M + ROUNDING_M);
    });

    it("invents another roof where the neighbourhood lies beyond the edge", () => {
      const alone = featuresOf(slot("houses", { column: -1 }));
      const flat = [1, 2, 3].flatMap((column) =>
        featuresOf(slot("houses", { column, roof: "flat" })),
      );
      const { comparison } = compare([...alone, ...flat], [WEST, EAST]);
      expect(sorted(comparison.otherVolumes)).toEqual(
        sorted(alone.map(featureKey)),
      );
    });
  });
});
