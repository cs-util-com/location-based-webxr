import { describe, expect, it } from "vitest";
import fc from "fast-check";

import type { LatLng, OsmFeature } from "../model/osm-feature.js";
import { addDryPlantModels, DRY_PLANT_KINDS } from "./dry-plant-models.js";
import {
  addDryPlants,
  dryCountryAt,
  dryPlantsOf,
  type DryPlant,
} from "./dry-plants.js";
import { enuFrameAt, type EnuFrame } from "./enu.js";
import {
  NEAR_COPY_FIELDS,
  NEAR_CORNER_FIELDS,
  NearModelBuilder,
} from "./near-models.js";

const VEGAS = { lat: 36.17, lng: -115.14 };
const COLOGNE = { lat: 50.94, lng: 6.96 };
const RIYADH = { lat: 24.7, lng: 46.7 };
const ALICE_SPRINGS = { lat: -23.7, lng: 133.88 };
const BOX = { minX: -250, minY: -250, maxX: 250, maxY: 250 };

type Metres = readonly [number, number];
const way = (
  frame: EnuFrame,
  id: number,
  tags: Record<string, string>,
  points: readonly Metres[],
): OsmFeature => ({
  type: "way",
  id,
  tags,
  geometry: points.map(([x, y]) => frame.toLatLng({ x, y })),
});
const square = (
  frame: EnuFrame,
  id: number,
  tags: Record<string, string>,
  [x, y]: Metres,
  half: number,
): OsmFeature =>
  way(frame, id, tags, [
    [x - half, y - half],
    [x + half, y - half],
    [x + half, y + half],
    [x - half, y + half],
    [x - half, y - half],
  ]);
const plantsAt = (
  at: LatLng,
  featuresOf: (frame: EnuFrame) => OsmFeature[] = () => [],
): DryPlant[] => {
  const frame = enuFrameAt(at);
  return dryPlantsOf(featuresOf(frame), { frame, box: BOX });
};
const isCactus = ({ kind }: DryPlant): boolean =>
  kind === "pear" || kind === "barrel" || kind === "column";

describe("dryPlantsOf", () => {
  it("grows in dry country and nowhere else", () => {
    // WHY: the rule is the climate. A bush of the desert on a meadow in
    // Cologne would be worse than no plant at all.
    expect(plantsAt(VEGAS).length).toBeGreaterThan(100);
    expect(plantsAt(COLOGNE)).toEqual([]);
  });

  it("knows cacti from the Americas only", () => {
    // WHY: a cactus in Arabia or Australia is the mistake everybody sees.
    expect(plantsAt(VEGAS).some(isCactus)).toBe(true);
    for (const at of [RIYADH, ALICE_SPRINGS]) {
      const plants = plantsAt(at);
      expect(plants.length).toBeGreaterThan(20);
      expect(plants.some(isCactus)).toBe(false);
    }
  });

  it("has no tall cactus where winters are hard", () => {
    // WHY: dry is not warm. The steppe of Wyoming has sage, not saguaros.
    expect(dryCountryAt({ lat: 42.8, lng: -106.3 }).mix.column).toBe(0);
    expect(dryCountryAt(VEGAS).mix.column).toBeGreaterThan(0);
  });

  it("leaves watered and paved ground alone", () => {
    // WHY: a golf course in the desert is green, and a cactus in a car park
    // or on a pitch contradicts the map.
    const watered: readonly Record<string, string>[] = [
      { leisure: "park" },
      { leisure: "golf_course" },
      { landuse: "grass" },
      { amenity: "parking" },
      { leisure: "pitch" },
      { natural: "water" },
      { landuse: "farmland" },
    ];
    for (const tags of watered) {
      const found = plantsAt(VEGAS, (f) => [square(f, 1, tags, [0, 0], 100)]);
      const inside = found.filter(
        ({ x, y }) => Math.abs(x) < 97 && Math.abs(y) < 97,
      );
      expect(inside, JSON.stringify(tags)).toEqual([]);
      expect(found.length).toBeGreaterThan(50);
    }
  });

  it("stands clear of houses, roads, rails and streams wherever they lie", () => {
    // WHY: a plant through a wall or on a road gives the invention away.
    fc.assert(
      fc.property(
        fc.integer({ min: -180, max: 180 }),
        fc.integer({ min: -180, max: 180 }),
        fc.integer({ min: 4, max: 40 }),
        fc.constantFrom<Record<string, string>>(
          { highway: "residential" },
          { highway: "footway" },
          { railway: "rail" },
          { waterway: "stream" },
        ),
        (x, y, half, line) => {
          const found = plantsAt(VEGAS, (f) => [
            square(f, 1, { building: "yes" }, [x, y], half),
            way(f, 2, line, [
              [-240, y],
              [240, x],
            ]),
          ]);
          const slope = (x - y) / 480;
          for (const p of found) {
            const inHouse =
              Math.abs(p.x - x) < half + 0.7 && Math.abs(p.y - y) < half + 0.7;
            const offM =
              Math.abs(p.y - (y + slope * (p.x + 240))) / Math.hypot(1, slope);
            const onLine = Math.abs(p.x) < 240 && offM < 2;
            expect(inHouse || onLine).toBe(false);
          }
        },
      ),
      { numRuns: 15 },
    );
  });

  it("does not grow where nobody can see it", () => {
    // WHY: the city's box is nearly 5 km wide. Filled to its edge it took half
    // a second and 8 MB for plants that are seen from 260 m.
    const frame = enuFrameAt(VEGAS);
    const box = { minX: -2400, minY: -2400, maxX: 2400, maxY: 2400 };
    for (const { x, y } of dryPlantsOf([], { frame, box })) {
      expect(Math.max(Math.abs(x), Math.abs(y))).toBeLessThanOrEqual(800);
    }
  });

  it("is the same from every frame and box", () => {
    // WHY: the page builds a new box as one walks; a desert that is laid out
    // anew each time would jump.
    const one = enuFrameAt(VEGAS);
    const two = enuFrameAt({ lat: VEGAS.lat + 0.0008, lng: VEGAS.lng + 0.001 });
    const placed = (frame: EnuFrame): Map<number, LatLng> =>
      new Map(
        dryPlantsOf([], { frame, box: BOX }).map((p) => [
          p.seed,
          frame.toLatLng(p),
        ]),
      );
    const [a, b] = [placed(one), placed(two)];
    const both = [...a].filter(([seed]) => b.has(seed));
    expect(both.length).toBeGreaterThan(50);
    for (const [seed, at] of both) {
      expect(b.get(seed)!.lat).toBeCloseTo(at.lat, 7);
      expect(b.get(seed)!.lng).toBeCloseTo(at.lng, 7);
    }
  });

  it("gathers in thickets with bare ground between", () => {
    // WHY: an even sprinkling is a pattern, and the eye finds it at once.
    const counts = new Map<string, number>();
    for (const { x, y } of plantsAt(VEGAS)) {
      const key = `${Math.floor(x / 50)},${Math.floor(y / 50)}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const all = Array.from(
      { length: 100 },
      (_, k) => counts.get(`${(k % 10) - 5},${Math.floor(k / 10) - 5}`) ?? 0,
    );
    const mean = all.reduce((sum, n) => sum + n, 0) / all.length;
    const spread = all.reduce((sum, n) => sum + (n - mean) ** 2, 0) / 100;
    // Places thrown at random would have a spread as large as their mean.
    expect(spread).toBeGreaterThan(1.5 * mean);
  });
});

describe("the models", () => {
  const models = new NearModelBuilder();
  const shapes = addDryPlantModels(models);
  DRY_PLANT_KINDS.forEach((kind) =>
    shapes[kind].forEach((id) => models.put(id, { x: 0, y: 0, h: 0 })),
  );
  const built = models.build()!;

  it("are small, stand on the ground and are finite", () => {
    // WHY: 64 triangles keep all of them in two draws, and hundreds are seen.
    for (const { first, count } of built.models) {
      expect(count / 3).toBeGreaterThan(8);
      expect(count / 3).toBeLessThanOrEqual(64);
      for (let c = first; c < first + count; c += 1) {
        const at = c * NEAR_CORNER_FIELDS;
        const [x, h, z] = built.corners.subarray(at, at + 3);
        expect(Number.isFinite(x! + h! + z!)).toBe(true);
        expect(h).toBeGreaterThanOrEqual(0);
        expect(Math.hypot(x!, z!)).toBeLessThan(1.2);
      }
    }
  });

  it("are put on the ground, each with its own size and tone", () => {
    // WHY: a plant in the air or a row of twins is what the eye catches.
    const out = new NearModelBuilder();
    const frame = enuFrameAt(VEGAS);
    addDryPlants(out, [], { frame, box: BOX, groundHeightM: () => 620 });
    const { places, tints, modelOf } = out.build()!;
    for (let at = 0; at < places.length; at += NEAR_COPY_FIELDS) {
      expect(places[at + 1]).toBe(620);
    }
    expect(new Set(tints).size).toBeGreaterThan(40);
    expect(new Set(modelOf).size).toBeGreaterThan(8);
    const damp = new NearModelBuilder();
    addDryPlants(damp, [], { frame: enuFrameAt(COLOGNE), box: BOX });
    expect(damp.build()).toBeUndefined();
  });
});
