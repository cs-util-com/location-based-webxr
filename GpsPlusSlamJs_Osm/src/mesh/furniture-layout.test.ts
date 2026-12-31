import { describe, expect, it } from "vitest";

import { featureKey, type OsmFeature } from "../model/osm-feature.js";
import { enuFrameAt, type EnuPoint } from "./enu.js";
import { LAYOUT_REACH_M, layoutFurniture } from "./furniture-layout.js";
import { buildPoiMarkers } from "./poi.js";
import { buildStreetFurniture, compassYawRad } from "./street-furniture.js";

/**
 * WHY THESE TESTS MATTER. A bin drawn in front of a bench or behind it is a
 * mapping error of a metre that everybody sees. Moving it is a lie of the same
 * metre, so it has to be small, and it must never put the bin into a wall, onto
 * a path or into something else.
 */
const frame = enuFrameAt({ lat: 49.41, lng: 8.69 });
let id = 1;
const node = (
  tags: Record<string, string>,
  x: number,
  y: number,
): OsmFeature & { type: "node" } => ({
  type: "node",
  id: id++,
  tags,
  position: frame.toLatLng({ x, y }),
});
const line = (
  tags: Record<string, string>,
  ...points: [number, number][]
): OsmFeature => ({
  type: "way",
  id: id++,
  tags,
  geometry: points.map(([x, y]) => frame.toLatLng({ x, y })),
});
/** A bench that looks north. */
const bench = (x = 0, y = 0) =>
  node({ amenity: "bench", direction: "0" }, x, y);
const bin = (x: number, y: number) => node({ amenity: "waste_basket" }, x, y);

/** Where each bin ends up, to the centimetre. */
const binsOf = (...features: OsmFeature[]): [number, number][] => {
  const nodes = features.filter((f) => f.type === "node");
  const items = nodes
    .filter((f) => f.tags["amenity"] !== undefined)
    .map((feature) => ({
      feature,
      kind: `amenity=${feature.tags["amenity"]}`,
      position: frame.toEnu(feature.position),
      mappedYaw: compassYawRad(feature.tags["direction"]),
    }));
  const round = (metres: number) => Math.round(metres * 100) / 100 + 0;
  return layoutFurniture(items, features, frame).flatMap(({ position }, i) =>
    items[i]!.kind === "amenity=waste_basket"
      ? [[round(position.x), round(position.y)] as [number, number]]
      : [],
  );
};

describe("a bin by a bench", () => {
  const inTheWay: Record<string, string>[] = [
    { barrier: "wall" },
    { building: "yes" },
    { natural: "water" },
    { amenity: "fountain" },
    { highway: "footway" },
  ];

  it("goes to the nearer side from the front, the back and the middle", () => {
    expect(binsOf(bench(), bin(0.4, 1.5))).toEqual([[1.2, 0.35]]);
    expect(binsOf(bench(), bin(-0.4, -1.5))).toEqual([[-1.2, -0.35]]);
    expect(binsOf(bench(), bin(0.1, 0.1))).toEqual([[1.2, 0.1]]);
  });

  it("stays where it stands beside the bench or away from it", () => {
    for (const [x, y] of [
      [1.3, 0],
      [-1.3, 2],
      [0, 3.2],
      [0.5, -8],
    ] as const) {
      expect(binsOf(bench(), bin(x, y))).toEqual([[x, y]]);
    }
    expect(binsOf(bin(4, 4))).toEqual([[4, 4]]);
  });

  it("takes the other side when the nearer one is taken", () => {
    const tree = node({ natural: "tree" }, 1.3, 0.3);
    expect(binsOf(bench(), tree, bin(0.4, 1))).toEqual([[-1.2, 0.35]]);
  });

  it("stays when a wall, a house, water or a path is in the way", () => {
    const across = (tags: Record<string, string>) => [
      line(tags, [0.9, -5], [0.9, 5]),
      line(tags, [-0.9, -5], [-0.9, 5]),
    ];
    for (const tags of inTheWay) {
      expect(binsOf(bench(), ...across(tags), bin(0.2, 1))).toEqual([[0.2, 1]]);
    }
  });

  it("does not go through a wall, water or a path to a place that is free", () => {
    // WHY: here both places keep their distance from the line, so only the
    // look at the way there can refuse them.
    for (const tags of inTheWay) {
      const between = line(tags, [-9, 1.2], [9, 1.2]);
      expect(binsOf(bench(), between, bin(0.2, 2))).toEqual([[0.2, 2]]);
      const beyond = line(tags, [-9, 2.8], [9, 2.8]);
      expect(binsOf(bench(), beyond, bin(0.2, 2))).toEqual([[1.2, 0.35]]);
    }
  });

  it("is not put right against a wall", () => {
    const close = line({ barrier: "wall" }, [1.4, -5], [1.4, 5]);
    expect(binsOf(bench(), close, bin(0.4, 1))).toEqual([[-1.2, 0.35]]);
  });

  it("is not put before the next bench", () => {
    // The bench to the east looks west, over the first one's east side.
    const other = node({ amenity: "bench", direction: "270" }, 3, 0.3);
    expect(binsOf(bench(), other, bin(0.4, 1))).toEqual([[-1.2, 0.35]]);
  });

  it("leaves a place that two bins want to the one with the lower id", () => {
    const [first, second] = [bin(0.4, 1.4), bin(0.5, 0.9)];
    const both = [
      [1.2, 0.35],
      [0.5, 0.9],
    ];
    expect(binsOf(bench(), first, second)).toEqual(both);
    expect(binsOf(second, first, bench())).toEqual([...both].reverse());
  });
});

describe("LAYOUT_REACH_M", () => {
  it("is 25 m, which the reaches of the rules nearly use up", () => {
    // WHY: a builder that goes cell by cell trusts a cell that knows this much
    // around an object. The reaches add up to 24.8 m, so one raised by a
    // little needs more; then this number and the builders have to follow.
    expect(LAYOUT_REACH_M).toBe(25);
  });
});

describe("the two layers that draw a bin", () => {
  it("put it in the same place, with or without the benches asked for", () => {
    const features = [bench(), bin(0.4, 1.5)];
    const wanted: EnuPoint = { x: 1.2, y: 0.35 };
    const options = {
      frame,
      groundHeightM: (p: OsmFeatureLatLng) => frame.toEnu(p).y,
    };
    const window = { south: 49, west: 8, north: 50, east: 9 };
    const marker = buildPoiMarkers(features, options)[1]!;
    const items = (["bench", "bin"] as const).map((kind) =>
      buildStreetFurniture(features, {
        ...options,
        window,
        kinds: kind === "bin" ? ["bin"] : ["bench", "bin"],
      }).at(-1)!,
    );
    for (const { position, groundHeightM } of [marker, ...items]) {
      expect(position.x).toBeCloseTo(wanted.x, 6);
      expect(position.y).toBeCloseTo(wanted.y, 6);
      // The ground of where it stands, not of where it was mapped.
      expect(groundHeightM).toBeCloseTo(wanted.y, 6);
    }
    for (const { guessed, key } of items) {
      expect(key).toBe(featureKey(features[1]!));
      expect(guessed).toEqual(["yaw", "position"]);
    }
  });
});

type OsmFeatureLatLng = (OsmFeature & { type: "node" })["position"];
