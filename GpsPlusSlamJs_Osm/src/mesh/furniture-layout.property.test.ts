/**
 * WHY THESE PROPERTIES MATTER. The places a rule goes wrong are the crowded
 * ones nobody writes down: two benches and three bins between a wall and a
 * path. Whatever stands there, a mapped direction stays, a bin is never put
 * into a wall, and every phone gets the same picture.
 */

import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { featureKey, type OsmFeature } from "../model/osm-feature.js";
import { uniformIn } from "../test-utils/uniform-arbitrary.js";
import { enuFrameAt, type EnuPoint } from "./enu.js";
import { vectorToSegment } from "./facing.js";
import { LAYOUT_REACH_M, layoutFurniture } from "./furniture-layout.js";
import { poiKind } from "./poi.js";
import { compassYawRad } from "./street-furniture.js";

const frame = enuFrameAt({ lat: 49.41, lng: 8.69 });
const spot = (reach: number) =>
  fc.record({ x: uniformIn(-reach, reach), y: uniformIn(-reach, reach) });

type Node = OsmFeature & { type: "node" };
const nodes = fc.array(
  fc.record({
    at: spot(5),
    tags: fc.constantFrom<Record<string, string>>(
      { amenity: "bench" },
      { amenity: "bench" },
      { amenity: "bench", direction: "70" },
      { amenity: "waste_basket" },
      { amenity: "waste_basket" },
      { amenity: "fountain" },
      { tourism: "artwork" },
      { natural: "tree" },
    ),
  }),
  { minLength: 2, maxLength: 12 },
);
const ways = (reach: number) =>
  fc.array(
    fc.record({
      line: fc.array(spot(reach), { minLength: 2, maxLength: 4 }),
      tags: fc.constantFrom<Record<string, string>>(
        { barrier: "wall" },
        { barrier: "hedge" },
        { building: "yes" },
        { natural: "water" },
        { highway: "footway" },
        { highway: "footway" },
      ),
    }),
    { maxLength: 5 },
  );
const place = fc.record({ nodes, ways: ways(9) }).map((drawn): OsmFeature[] => [
  ...drawn.nodes.map(({ at, tags }, i) => ({
    type: "node" as const,
    id: i + 1,
    tags,
    position: frame.toLatLng(at),
  })),
  ...drawn.ways.map(({ line, tags }, i) => ({
    type: "way" as const,
    id: i + 1,
    tags,
    geometry: line.map((p) => frame.toLatLng(p)),
  })),
]);

const laidOut = (features: readonly OsmFeature[]) => {
  const items = features
    .filter((f): f is Node => f.type === "node")
    .flatMap((feature) => {
      const kind = poiKind(feature.tags);
      if (kind === undefined) return [];
      const mappedYaw = compassYawRad(feature.tags["direction"]);
      const position = frame.toEnu(feature.position);
      return [{ feature, kind, position, mappedYaw }];
    });
  return layoutFurniture(items, features, frame).map((placed, i) => ({
    ...placed,
    ...items[i]!,
    position: placed.position,
    mapped: items[i]!.position,
  }));
};
type LaidOut = ReturnType<typeof laidOut>[number];

const segmentsOf = (features: readonly OsmFeature[], key: string) =>
  features.flatMap((f) => {
    if (f.type !== "way" || f.tags[key] === undefined) return [];
    const line = f.geometry.map((p) => frame.toEnu(p));
    return line.slice(1).map((b, i): [EnuPoint, EnuPoint] => [line[i]!, b]);
  });

describe("layoutFurniture (properties)", () => {
  it("keeps every mapped direction and moves nothing but bins", () => {
    fc.assert(
      fc.property(place, (features) => {
        for (const item of laidOut(features)) {
          const { yaw, mappedYaw = yaw, mapped, position, kind } = item;
          expect(yaw >= 0 && yaw < 2 * Math.PI).toBe(true);
          expect(Math.cos(yaw - mappedYaw)).toBeCloseTo(1, 9);
          expect(position === mapped || kind === "amenity=waste_basket").toBe(
            true,
          );
        }
      }),
      { numRuns: 300 },
    );
  });

  it("puts a moved bin clear of walls and paths, 3 m away at most", () => {
    let moved = 0;
    fc.assert(
      fc.property(place, (features) => {
        const walls = ["barrier", "building", "natural"].flatMap((key) =>
          segmentsOf(features, key),
        );
        const paths = segmentsOf(features, "highway");
        for (const { isMoved, position, mapped } of laidOut(features)) {
          if (!isMoved) continue;
          moved++;
          const clear = (lines: typeof walls) =>
            Math.min(
              ...lines.map(([a, b]) => vectorToSegment(position, a, b).d),
            );
          expect(clear(walls)).toBeGreaterThanOrEqual(0.5);
          expect(clear(paths)).toBeGreaterThanOrEqual(0.75);
          expect(
            Math.hypot(position.x - mapped.x, position.y - mapped.y),
          ).toBeLessThanOrEqual(3);
        }
      }),
      { numRuns: 1000 },
    );
    // NOT EMPTY: a rule that never moved a bin would pass too.
    expect(moved).toBeGreaterThan(50);
  });

  it("gives the same in any order, and whatever lies further off", () => {
    const byKey = (items: LaidOut[]) =>
      new Map(
        items.map(({ feature, position, yaw }) => [
          featureKey(feature),
          { position, yaw },
        ]),
      );
    const far = LAYOUT_REACH_M + 25;
    fc.assert(
      fc.property(
        place.chain((features) =>
          fc.tuple(
            fc.constant(features),
            fc.shuffledSubarray(features, { minLength: features.length }),
          ),
        ),
        nodes,
        ([features, shuffled], others) => {
          const beyond = others.map(({ at, tags }, i): OsmFeature => ({
            type: "node",
            id: 100 + i,
            tags,
            position: frame.toLatLng({ x: at.x + far, y: at.y }),
          }));
          const alone = byKey(laidOut(features));
          const among = byKey(laidOut([...beyond, ...shuffled]));
          for (const [key, placed] of alone) {
            expect(among.get(key)).toEqual(placed);
          }
        },
      ),
      { numRuns: 500 },
    );
  });
});
