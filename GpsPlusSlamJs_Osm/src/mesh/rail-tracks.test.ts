import { describe, expect, it } from "vitest";

import type { LatLng, OsmFeature, OsmTags } from "../model/osm-feature.js";
import { enuFrameAt, type EnuPoint } from "./enu.js";
import type { MeshData } from "./mesh-data.js";
import { buildRailTracks, isRailTrack, railGaugeM } from "./rail-tracks.js";

const frame = enuFrameAt({ lat: 50.94, lng: 6.96 });

const track = (
  tags: OsmTags,
  points: readonly (readonly [number, number])[] = [
    [0, 0],
    [100, 0],
  ],
): OsmFeature => ({
  type: "way",
  id: 1,
  tags,
  geometry: points.map(([x, y]) => frame.toLatLng({ x, y })),
});

interface Vertex extends EnuPoint {
  readonly h: number;
}

const vertices = ({ positions }: MeshData): Vertex[] =>
  Array.from({ length: positions.length / 3 }, (_, i) => ({
    x: positions[3 * i]!,
    h: positions[3 * i + 1]!,
    y: -positions[3 * i + 2]!,
  }));

const rails = (feature: OsmFeature, options = {}): MeshData =>
  buildRailTracks([feature], { frame, ...options }).find(
    ({ part }) => part === "rails",
  )!.mesh;

const partsOf = (feature: OsmFeature): string[] =>
  buildRailTracks([feature], { frame }).map(({ part }) => part);

describe("which tracks are drawn", () => {
  // Why this test matters: the map keeps lines that are gone, planned or under
  // the ground beside the ones in use, under the same key.
  it.each([
    "rail",
    "light_rail",
    "subway",
    "tram",
    "narrow_gauge",
    "funicular",
    "monorail",
    "preserved",
  ])("%s is", (railway) => {
    expect(isRailTrack(track({ railway }))).toBe(true);
    expect(isRailTrack(track({ railway, tunnel: "yes" }))).toBe(false);
    expect(isRailTrack(track({ railway, layer: "-1" }))).toBe(false);
  });

  it.each<OsmTags>([
    { railway: "disused" },
    { railway: "abandoned" },
    { railway: "razed" },
    { railway: "proposed" },
    { railway: "construction" },
    { railway: "platform" },
    { railway: "rail", disused: "yes" },
    { railway: "rail", abandoned: "yes" },
    { railway: "rail", area: "yes" },
    { highway: "track" },
  ])("%o is not", (tags) => {
    expect(isRailTrack(track(tags))).toBe(false);
    expect(partsOf(track(tags))).toEqual([]);
  });

  // Why this test matters: a station can be a node with a track's tag, and a
  // node has no line to draw.
  it("a node is not", () => {
    const { lat, lng } = frame.origin;
    const node: OsmFeature = {
      type: "node",
      id: 2,
      tags: { railway: "rail" },
      position: { lat, lng },
    };
    expect(isRailTrack(node)).toBe(false);
  });
});

describe("a track's shape", () => {
  // Why this test matters: the bed is what makes two thin lines a railway from
  // a bridge's distance; in a street it would cover the street.
  it("has a bed on its own ground and none in a street", () => {
    expect(partsOf(track({ railway: "rail" }))).toEqual(["bed", "rails"]);
    expect(partsOf(track({ railway: "rail", embedded: "no" }))).toEqual([
      "bed",
      "rails",
    ]);
    for (const tags of [
      { railway: "tram" },
      { railway: "light_rail", embedded: "yes" },
      { railway: "rail", highway: "service" },
      { railway: "monorail" },
    ] as OsmTags[]) {
      expect(partsOf(track(tags)), JSON.stringify(tags)).toEqual(["rails"]);
    }
  });

  // Why this test matters: the gauge is free text, and a wrong unit or a list
  // would draw rails metres apart or none.
  it("reads the gauge, and takes the standard one for what it cannot read", () => {
    expect(railGaugeM({ gauge: "1067" })).toBeCloseTo(1.067);
    expect(railGaugeM({ gauge: "1435;1000" })).toBeCloseTo(1.435);
    for (const gauge of ["standard", "", "0", "-1435", "1.435", "99999"]) {
      expect(railGaugeM({ gauge }), gauge).toBeCloseTo(1.435);
    }
    expect(railGaugeM({})).toBeCloseTo(1.435);
  });

  // Why this test matters: a wrong gauge is seen where a narrow line runs
  // beside a wide one, and rails off the middle hang over their bed.
  it("lays the rails their gauge apart on the middle of the bed", () => {
    const north = vertices(
      rails(track({ railway: "rail", gauge: "1000" })),
    ).map(({ y }) => y);
    const left = north.filter((y) => y > 0);
    const middle = (Math.min(...left) + Math.max(...left)) / 2;
    expect(middle).toBeCloseTo(0.5);
    expect(Math.min(...north)).toBeCloseTo(-Math.max(...north));
  });

  // Why this test matters: a train on a beam has no rails beside it.
  it("draws a monorail as one beam", () => {
    expect(rails(track({ railway: "monorail" })).triangleCount).toBe(2);
    expect(rails(track({ railway: "tram" })).triangleCount).toBe(4);
  });

  // Why this test matters: a face wound the other way is culled from above.
  it("faces up", () => {
    const line = [
      [0, 0],
      [40, 10],
      [60, 50],
    ] as const;
    for (const { mesh } of buildRailTracks([track({ railway: "rail" }, line)], {
      frame,
    })) {
      const at = vertices(mesh);
      for (let t = 0; t < mesh.indices.length; t += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => at[mesh.indices[t + k]!]!);
        // Counter-clockwise seen from above, in east and north.
        expect(
          (b!.x - a!.x) * (c!.y - a!.y) - (b!.y - a!.y) * (c!.x - a!.x),
        ).toBeGreaterThan(0);
      }
    }
  });

  // Why this test matters: one number that is not finite deletes the whole
  // draw call the tracks share with the roads.
  it("stays finite on repeated points, a turn back and a ground with a hole", () => {
    const line = [
      [0, 0],
      [0, 0],
      [50, 0],
      [10, 0],
      [10, 0],
    ] as const;
    const parts = buildRailTracks([track({ railway: "rail" }, line)], {
      frame,
      groundHeightM: () => Number.NaN,
    });
    expect(parts).toHaveLength(2);
    for (const { mesh } of parts) {
      expect([...mesh.positions].every(Number.isFinite)).toBe(true);
      for (const { x, y } of vertices(mesh)) {
        expect(Math.hypot(x, y)).toBeLessThan(60);
      }
    }
    expect(
      partsOf(
        track({ railway: "rail" }, [
          [0, 0],
          [0, 0],
        ]),
      ),
    ).toEqual([]);
  });
});

describe("a track's height", () => {
  const hill = (p: LatLng): number => {
    const { x, y } = frame.toEnu(p);
    // Its ridges run aslant to a track that runs east.
    return 5 * Math.sin((x + y) / 20);
  };

  // Why this test matters: a straight track has points hundreds of metres
  // apart, and between them the ground may rise over it.
  it("follows the ground between its own points, and costs nothing on flat ground", () => {
    const line = track({ railway: "rail" }, [
      [0, 0],
      [200, 0],
    ]);
    expect(rails(line).triangleCount).toBe(4);
    const [bed] = buildRailTracks([line], { frame, groundHeightM: hill });
    const at = vertices(bed!.mesh);
    const { indices } = bed!.mesh;
    expect(indices.length / 3).toBeLessThan(80);
    // At the middle of every edge of every triangle (the bed lies 1.5 cm low).
    // Between two probes a piece may miss its limits by a few centimetres.
    for (let i = 0; i < indices.length; i += 1) {
      const [a, b] = [i, i % 3 === 2 ? i - 2 : i + 1].map(
        (k) => at[indices[k]!]!,
      );
      const middle = { x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 };
      const over = (a!.h + b!.h) / 2 - hill(frame.toLatLng(middle));
      expect(over).toBeGreaterThan(-0.11);
      expect(over).toBeLessThan(0.15);
    }
  });

  // Why this test matters: rails draped apart from their bed sink into it.
  it("keeps the rails 9.5 cm over their bed, also on a cross slope", () => {
    const slope = (p: LatLng): number => 0.2 * frame.toEnu(p).y;
    const [bed, rail] = buildRailTracks([track({ railway: "rail" })], {
      frame,
      groundHeightM: slope,
    });
    for (const { y, h } of vertices(bed!.mesh)) {
      expect(h).toBeCloseTo(0.2 * y - 0.015, 4);
    }
    for (const { y, h } of vertices(rail!.mesh)) {
      expect(h).toBeCloseTo(0.2 * y + 0.08, 4);
    }
  });

  // Why this test matters: on the ground a bridge's track lies in the river.
  it("lies on its bridge", () => {
    const mesh = rails(track({ railway: "rail", bridge: "yes" }), {
      groundHeightM: () => 0,
      heightFor: () => () => 12,
    });
    for (const { h } of vertices(mesh)) expect(h).toBeCloseTo(12.08, 4);
  });

  // Why this test matters: a road is straight between its own points, so it
  // can lie over the ground its tram runs on; the bridge over the track is
  // another level, and the rails must not climb to it.
  it("lies on the road it runs in, and not on one far over it", () => {
    const road = (heightM: number) => ({
      groundHeightM: () => 0,
      roadHeightsAt: () => [heightM],
    });
    const heights = (heightM: number): number[] =>
      vertices(rails(track({ railway: "tram" }), road(heightM))).map(
        ({ h }) => h,
      );
    for (const h of heights(0.3)) expect(h).toBeCloseTo(0.335, 4);
    for (const h of heights(6)) expect(h).toBeCloseTo(0.035, 4);
    for (const h of heights(-0.3)) expect(h).toBeCloseTo(0.035, 4);
  });

  // Why this test matters: a piece of track may hang 12 cm over a dip, and a
  // bed that does so on a level crossing covers the edges of the street. A road
  // can also lie under the ground, for it is straight between its points.
  it("keeps the bed under a road that crosses it, also in a dip", () => {
    const dip = ({ x }: EnuPoint): number => 0.1 * Math.min(1, (x / 12) ** 2);
    const inRoad = ({ x }: EnuPoint): boolean => Math.abs(x) <= 3;
    const line = track({ railway: "rail" }, [
      [-30, 0],
      [30, 0],
    ]);
    const highest = (sunkM: number, roads: boolean, reach = 3): number => {
      const [bed] = buildRailTracks([line], {
        frame,
        groundHeightM: (p) => dip(frame.toEnu(p)),
        ...(roads && {
          roadHeightsAt: (p: EnuPoint) => (inRoad(p) ? [dip(p) - sunkM] : []),
        }),
      });
      // Along the bed, where the road lies: how far it is over that.
      const at = vertices(bed!.mesh).filter(({ y }) => y > 0);
      const over = [-1, -0.5, 0, 0.5, 1].map((share) => {
        const x = share * reach;
        const b = at.findIndex((v) => v.x >= x);
        const [from, to] = [at[b - 1]!, at[b]!];
        const t = (x - from.x) / (to.x - from.x);
        return from.h + (to.h - from.h) * t - (dip({ x, y: 0 }) - sunkM);
      });
      return Math.max(...over);
    };
    expect(highest(0, false)).toBeGreaterThan(0.05);
    // A road's own lift is 0 or more.
    expect(highest(0, true)).toBeLessThan(0);
    // At a sunken road's own edge the last 1.5 m may not reach down to it.
    expect(highest(0.2, true, 1.5)).toBeLessThan(0);
  });

  // Why this test matters: a bed is lifted onto a ridge that runs along it, and
  // that would lift it over the street that crosses there.
  it("is not lifted over a road by a ridge along the track", () => {
    const ridge = ({ y }: EnuPoint): number =>
      0.3 * Math.max(0, 1 - Math.abs(y));
    const bed = (roads: boolean): number[] =>
      vertices(
        buildRailTracks([track({ railway: "rail" })], {
          frame,
          groundHeightM: (p) => ridge(frame.toEnu(p)),
          ...(roads && { roadHeightsAt: (p: EnuPoint) => [ridge(p)] }),
        })[0]!.mesh,
      ).map(({ h }) => h);
    expect(Math.min(...bed(false))).toBeGreaterThan(0.2);
    expect(Math.max(...bed(true))).toBeLessThan(0);
  });

  // Why this test matters: the surface of a bridge asks what ground a track
  // takes, and a tram's two rails alone would leave most of it out.
  it("says which strip of ground it takes, with a bed or without", () => {
    for (const railway of ["rail", "tram"]) {
      const { covers } = buildRailTracks([track({ railway })], {
        frame,
        groundHeightM: () => 4,
      }).at(-1)!;
      const at = vertices(covers());
      expect(Math.max(...at.map(({ y }) => y))).toBeCloseTo(1.5175, 3);
      expect(Math.min(...at.map(({ y }) => y))).toBeCloseTo(-1.5175, 3);
      for (const { h } of at) expect(h).toBeCloseTo(4, 4);
    }
  });
});
