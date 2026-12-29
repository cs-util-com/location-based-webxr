import { describe, expect, it } from "vitest";

import type { OsmFeature, OsmTags } from "../model/osm-feature.js";
import { enuFrameAt } from "./enu.js";
import {
  WATER_KINDS,
  WATER_WAVES,
  waterLines,
  waterRankOf,
  type WaterLine,
} from "./water-kinds.js";

const box = (width: number, height: number) => [
  [
    { x: 0, y: 0 },
    { x: width, y: 0 },
    { x: width, y: height },
    { x: 0, y: height },
  ],
];
const kindOf = (
  tags: OsmTags,
  rings = box(60, 2000),
  lines: readonly WaterLine[] = [],
) => WATER_KINDS[waterRankOf(tags, rings, lines)]!;

const middle = (speed: number): WaterLine => ({
  speed,
  points: [
    { x: 30, y: -10 },
    { x: 30, y: 900 },
    { x: 30, y: 2100 },
  ],
});

describe("waterRankOf", () => {
  // Why this test matters: a pond with the waves of a lake looks like a sea
  // storm in a bathtub.
  it("gives small water small waves", () => {
    const wavesOf = (side: number) =>
      kindOf({ natural: "water" }, box(side, side)).waves;
    expect(wavesOf(10)).toBe(WATER_WAVES.pond);
    expect(wavesOf(100)).toBe(WATER_WAVES.river);
    expect(wavesOf(300)).toBe(WATER_WAVES.river);
    expect(wavesOf(400)).toBe(WATER_WAVES.sea);
  });

  // Why this test matters: a canal is as wide as a river and has no surf.
  it("keeps a canal calm at its walls, whatever its width", () => {
    const river = kindOf({ natural: "water", water: "river" });
    const canals: OsmTags[] = [
      { natural: "water", water: "canal" },
      { waterway: "canal" },
    ];
    for (const tags of canals) {
      const canal = kindOf(tags);
      expect(canal.surf).toBeLessThan(river.surf / 3);
      expect(canal.flows).toBe(false);
    }
  });

  // Why this test matters: the foam is ordered by kind: most at the sea, less
  // at a river, next to none at a pond.
  it("orders the foam from the sea to the pond", () => {
    const sea = kindOf({ natural: "water", water: "lagoon" }, box(900, 900));
    const river = kindOf({ natural: "water", water: "river" });
    const pond = kindOf({ natural: "water" }, box(10, 10));
    expect(sea.surf).toBeGreaterThan(river.surf);
    expect(river.surf).toBeGreaterThan(pond.surf);
  });

  // Why this test matters: a wide river is no sea; its waves would jump where
  // the river is mapped in a wide piece beside a narrow one.
  it("gives a river the waves of a river at any width", () => {
    const wide = kindOf({ natural: "water", water: "river" }, box(600, 4000));
    expect(wide.waves).toBe(WATER_WAVES.river);
    expect(wide.flows).toBe(true);
  });

  // Why this test matters: much water is mapped as water and nothing more.
  it("asks the lines inside where the tags say nothing", () => {
    const plain = { natural: "water" };
    expect(kindOf(plain, undefined, [middle(1)]).flows).toBe(true);
    expect(kindOf(plain, undefined, [middle(0)]).surf).toBeLessThan(0.2);
    expect(kindOf(plain).flows).toBe(false);
    const lake = { natural: "water", water: "lake" };
    expect(kindOf(lake, undefined, [middle(1)]).flows).toBe(false);
  });
});

describe("waterLines", () => {
  // Why this test matters: a stream in a pipe moves nothing above it.
  it("reads rivers, streams and canals on the surface", () => {
    const frame = enuFrameAt({ lat: 50, lng: 7 });
    const way = (tags: OsmTags): OsmFeature => ({
      type: "way",
      id: 1,
      tags,
      geometry: [
        { lat: 50, lng: 7 },
        { lat: 50.001, lng: 7 },
      ],
    });
    const speeds = waterLines(
      [
        way({ waterway: "river" }),
        way({ waterway: "stream" }),
        way({ waterway: "canal" }),
        way({ waterway: "stream", tunnel: "culvert" }),
        way({ highway: "path" }),
      ],
      frame,
    ).map(({ speed }) => speed);
    expect(speeds).toEqual([1, 0.6, 0]);
  });
});
