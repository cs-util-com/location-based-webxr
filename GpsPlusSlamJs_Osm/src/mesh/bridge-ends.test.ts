import { describe, expect, it } from "vitest";

import type { LatLng, OsmFeature } from "../model/osm-feature.js";
import {
  bridgeWaysBeyond,
  waysAtBridges,
  withBridgeDecks,
} from "./bridge-decks.js";
import { levelEnds, type BridgeLine } from "./bridge-ends.js";
import { enuFrameAt } from "./enu.js";

/**
 * WHY THESE TESTS MATTER. Each way of a bridge found its own height at the
 * bank. A tram that comes down slowly ended up to 1.3 m over the carriageway
 * it lies in, and the surface of the bridge stood up there as a grey spike.
 * The rule that levels them moves ways on land, so it must not reach a bridge
 * or a track that has its own height for a reason.
 */

const frame = enuFrameAt({ lat: 47, lng: 8 });
const at = (x: number, y: number): LatLng => frame.toLatLng({ x, y });
type Way = Extract<OsmFeature, { type: "way" }>;
let id = 0;
const way = (
  tags: Record<string, string>,
  y: number,
  from: number,
  to: number,
): Way => ({
  type: "way",
  id: ++id,
  tags,
  geometry: [at(from, y), at(to, y)],
});
const TRAM = { railway: "tram" };
const RAIL = { railway: "rail" };
const ROAD = { highway: "residential" };
const PAVEMENT = { highway: "footway" };

/** A river from 0 to 100; the quay's last metres west of it slope down. */
const quay = (position: LatLng): number => {
  const { x } = frame.toEnu(position);
  if (x > 0.1 && x < 99.9) return 0;
  return x > 0 || x < -12 ? 10 : 10 + Math.min(0, (-12 - x) / 4);
};
/** The land, the bridge and the far land of one way. */
const across = (tags: Record<string, string>, y: number, more = {}): Way[] => [
  way(tags, y, -200, 0),
  way({ ...tags, bridge: "yes", ...more }, y, 0, 100),
  way(tags, y, 100, 200),
];
const heightAtBank = (all: readonly OsmFeature[], bridge: Way, y: number) => {
  const { heightFor } = withBridgeDecks({ frame, groundHeightM: quay }, all);
  return (heightFor?.(bridge) ?? quay)(at(0, y));
};

describe("the ends of a bridge's ways", () => {
  it("are level where a tram lies in the carriageway, with the pavement too", () => {
    const [road, tram, walk] = [
      across(ROAD, 0),
      across(TRAM, 1.4),
      across(PAVEMENT, -6),
    ];
    const all = [...road, ...tram, ...walk];
    const alone = heightAtBank(tram, tram[1]!, 1.4);
    // THE FAULT: by itself the carriageway ends lower than the tram in it.
    expect(alone - heightAtBank(road, road[1]!, 0)).toBeGreaterThan(0.3);
    expect(heightAtBank(all, tram[1]!, 1.4)).toBeCloseTo(alone, 2);
    expect(heightAtBank(all, road[1]!, 0)).toBeCloseTo(alone, 2);
    expect(heightAtBank(all, walk[1]!, -6)).toBeCloseTo(alone, 2);
    // THE ROAD BEHIND IT meets it there, and is no higher than its slope says.
    expect(heightAtBank(all, road[0]!, 0)).toBeCloseTo(alone, 2);
  });

  it.each([
    ["on another layer", ROAD, 1.4, { layer: "2" }],
    ["with a wide gap between", ROAD, 12, {}],
    ["two tracks side by side", RAIL, 4, {}],
  ])("stay as they are: %s", (_, tags, y, more) => {
    // WHY: raising a whole set of tracks to its highest one lifted hundreds of
    // metres of railway, and another deck has another height.
    const own = across(tags, y, more);
    const all = [...across(TRAM, 0), ...own];
    expect(heightAtBank(all, own[1]!, y)).toBeCloseTo(
      heightAtBank(own, own[1]!, y),
      6,
    );
  });

  it("stay as they are where the map outlines two bridges", () => {
    const outline = (from: number, to: number): Way => ({
      type: "way",
      id: ++id,
      tags: { man_made: "bridge", layer: "1" },
      geometry: [
        at(-1, from),
        at(101, from),
        at(101, to),
        at(-1, to),
        at(-1, from),
      ],
    });
    const road = across(ROAD, 6.5);
    const both = [...across(TRAM, 0), ...road];
    const level = heightAtBank(both, road[1]!, 6.5);
    const apart = [...both, outline(-2, 2), outline(3.2, 10)];
    expect(level - heightAtBank(apart, road[1]!, 6.5)).toBeGreaterThan(0.3);
  });

  it("are level or not whichever of the two the map lists first", () => {
    // WHY: two ways that meet the bank at an angle to each other were side by
    // side seen from the one and one behind the other seen from the other.
    const lineAt = (y: number, degrees: number): BridgeLine => {
      const turn = (degrees * Math.PI) / 180;
      const far = { x: 50 * Math.cos(turn), y: y + 50 * Math.sin(turn) };
      return {
        way: way({ ...ROAD, bridge: "yes" }, y, 0, 50),
        line: [
          { p: { x: 0, y }, joint: at(0, y) },
          { p: far, joint: undefined },
        ],
      };
    };
    const [a, b] = [lineAt(0, -20), lineAt(5, -45)];
    expect(levelEnds([a, b])).toEqual([]);
    expect(levelEnds([b, a])).toEqual([]);
    // Both within 30 degrees of square to the line between them.
    const c = lineAt(5, -25);
    expect(levelEnds([a, c])).toHaveLength(1);
    expect(levelEnds([c, a])).toHaveLength(1);
  });

  it.each([
    ["a funicular", { railway: "funicular" }],
    ["a rack railway", { railway: "rail", rack: "abt" }],
  ])("leave %s at its own height", (_, tags) => {
    // WHY: nothing brings such a track down behind the bridge, so a raised end
    // stood in the air over the track that leads to it.
    const [road, track] = [across(ROAD, 1.4), across(tags, 0)];
    const all = [...across(TRAM, 2.8), ...road, ...track];
    expect(heightAtBank(all, track[1]!, 0)).toBeCloseTo(
      heightAtBank(track, track[1]!, 0),
      6,
    );
    expect(heightAtBank(all, road[1]!, 1.4)).toBeGreaterThan(
      heightAtBank(all, track[1]!, 0) + 0.3,
    );
  });

  it("raise a road alike, whichever cell of the map knows the tram", () => {
    // WHY: a map is built cell by cell. A cell that has only the road behind
    // the bridge must hear of the tram that holds the bridge's end up.
    const [road, tram] = [across(ROAD, 0), across(TRAM, 1.4)];
    const all = [...road, ...tram];
    const cell = [road[0]!];
    const beyond = bridgeWaysBeyond([waysAtBridges(cell), waysAtBridges(all)])(
      waysAtBridges(cell),
      (key) => key === `way/${road[0]!.id}`,
    );
    expect(heightAtBank([...cell, ...beyond], road[0]!, 0)).toBeCloseTo(
      heightAtBank(all, road[0]!, 0),
      6,
    );
  });
});
