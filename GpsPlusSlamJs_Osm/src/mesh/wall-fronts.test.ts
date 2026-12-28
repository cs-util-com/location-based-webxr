import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  featureKey,
  type OsmFeature,
  type OsmTags,
} from "../model/osm-feature.js";
import { buildBuildings, type BuildingVolume } from "./buildings.js";
import { enuFrameAt } from "./enu.js";
import { FRONT_GROUND, FRONT_PATTERN } from "./front-rules.js";
import {
  FRONT_DOOR,
  FRONT_STEPS,
  WALL_FRONT_BYTES,
  wallFronts,
} from "./wall-fronts.js";

const frame = enuFrameAt({ lat: 50, lng: 8 });
type Point = readonly [x: number, y: number];

const building = (
  id: number,
  tags: OsmTags,
  ring: readonly Point[],
): OsmFeature => ({
  type: "way",
  id,
  tags,
  geometry: [...ring, ring[0]!].map(([x, y]) => frame.toLatLng({ x, y })),
});
const box = (x: number, y: number, w: number, d: number): Point[] => [
  [x, y],
  [x + w, y],
  [x + w, y + d],
  [x, y + d],
];

/** One wall quad as a test wants to read it. */
interface Read {
  readonly length: number;
  readonly normal: Point;
  readonly bays: number;
  readonly uppers: number;
  readonly pattern: number;
  readonly door: boolean;
  readonly ground: number;
  readonly from: number;
  readonly to: number;
  /** The floor coordinate at the foot and at the top of the wall. */
  readonly foot: number;
  readonly top: number;
}

const wallsWithFronts = (
  features: readonly OsmFeature[],
  key: string,
  groundHeightM?: (p: { lat: number; lng: number }) => number,
): Read[] => {
  const volumes = buildBuildings(features, {
    frame,
    inventedRoofs: false,
    ...(groundHeightM === undefined ? {} : { groundHeightM }),
  });
  const fronts = wallFronts({
    known: volumes,
    drawn: volumes,
    tagsByKey: new Map(features.map((f) => [featureKey(f), f.tags])),
    latitudeDeg: 50,
  });
  return volumes
    .filter((v) => v.feature === key)
    .flatMap((v) => readWalls(v, fronts.get(v)));
};

function readWalls(volume: BuildingVolume, bytes?: Uint8Array): Read[] {
  if (bytes === undefined) return [];
  const { positions: p, normals: n } = volume.mesh;
  expect(bytes).toHaveLength((p.length / 3) * WALL_FRONT_BYTES);
  const view = new DataView(bytes.buffer, bytes.byteOffset);
  const out: Read[] = [];
  for (let i = 0; i < p.length / 3; i += 1) {
    const at = i * WALL_FRONT_BYTES;
    if (bytes[at + 4] === 0) continue;
    const o = i * 3;
    const style = bytes[at + 7]!;
    out.push({
      length: Math.hypot(p[o + 3]! - p[o]!, p[o + 5]! - p[o + 2]!),
      normal: [n[o]!, n[o + 2]!],
      bays: bytes[at + 4]!,
      uppers: bytes[at + 5]!,
      pattern: style & 7,
      door: (style & FRONT_DOOR) !== 0,
      ground: (style >> 4) & 3,
      from: view.getInt16(at, true) / FRONT_STEPS,
      to: view.getInt16(at + WALL_FRONT_BYTES, true) / FRONT_STEPS,
      foot: view.getInt16(at + 2, true) / FRONT_STEPS,
      top: view.getInt16(at + 3 * WALL_FRONT_BYTES + 2, true) / FRONT_STEPS,
    });
    i += 3;
  }
  return out;
}

const flats = { building: "apartments", "building:levels": "5" };

describe("wallFronts", () => {
  // WHY: the number of floors is the one thing about a front the map often
  // knows, and a viewer counts them.
  it("draws the mapped number of floors", () => {
    for (const levels of [2, 3, 5, 8, 14]) {
      const walls = wallsWithFronts(
        [
          building(
            7,
            { ...flats, "building:levels": String(levels) },
            box(0, 0, 30, 25),
          ),
        ],
        "way/7",
      );
      expect(walls.length).toBeGreaterThan(0);
      for (const wall of walls) expect(wall.uppers).toBe(levels - 1);
    }
  });

  // WHY: whole windows only. The first bay starts after the corner and the
  // last ends before the next one, on walls of every length.
  it("keeps a margin at both corners", () => {
    fc.assert(
      fc.property(
        fc.double({ min: 4, max: 90, noNaN: true }),
        fc.double({ min: 4, max: 90, noNaN: true }),
        fc.integer({ min: 1, max: 5000 }),
        (w, d, id) => {
          const walls = wallsWithFronts(
            [building(id, flats, box(0, 0, w, d))],
            `way/${id}`,
          );
          for (const wall of walls) {
            const bayM = wall.length / (wall.to - wall.from);
            expect(-wall.from * bayM).toBeGreaterThan(0.3);
            expect((wall.to - wall.bays) * bayM).toBeGreaterThan(0.3);
          }
        },
      ),
      { numRuns: 60 },
    );
  });

  // WHY: windows into the neighbour's living room are the plainest mistake in
  // a closed street.
  it("leaves a wall two houses share blank", () => {
    const row = [0, 1, 2].map((i) =>
      building(10 + i, flats, box(i * 14, 0, 14, 12)),
    );
    const walls = wallsWithFronts(row, "way/11");
    expect(walls.length).toBeGreaterThan(0);
    for (const wall of walls)
      expect(Math.abs(wall.normal[0])).toBeLessThan(0.5);
  });

  // WHY: a tower beside a shop looks out over it, so only a neighbour of about
  // its own height hides its wall.
  it("opens the wall of a tower over a low neighbour", () => {
    const tower = { building: "office", "building:levels": "20" };
    const east = (neighbourLevels: string): Read[] =>
      wallsWithFronts(
        [
          building(21, tower, box(0, 0, 25, 25)),
          building(
            22,
            { building: "office", "building:levels": neighbourLevels },
            box(25, 0, 25, 25),
          ),
        ],
        "way/21",
      ).filter((wall) => wall.normal[0] > 0.9);
    expect(east("2")).toHaveLength(1);
    expect(east("20")).toHaveLength(0);
  });

  // WHY: the parts of one building stand against each other everywhere. Taken
  // for neighbours, they would leave every step of it a bare wall.
  it("keeps the windows of a part above the part beside it", () => {
    const office = { "building:part": "yes" };
    const features = [
      building(24, { building: "office" }, box(0, 0, 40, 20)),
      building(25, { ...office, "building:levels": "5" }, box(0, 0, 20, 20)),
      building(26, { ...office, "building:levels": "7" }, box(20, 0, 20, 20)),
    ];
    const west = wallsWithFronts(features, "way/26").filter(
      (wall) => wall.normal[0] < -0.9,
    );
    expect(west).toHaveLength(1);
  });

  // WHY: mappers put a point on a straight wall where a neighbour ends, and
  // draw round towers as many short walls. The windows run on across them.
  it("runs one front across a kink and around a round tower", () => {
    const kinked = wallsWithFronts(
      [
        building(31, flats, [
          [0, 0],
          [9, 0],
          [24, 0],
          [24, 20],
          [0, 20],
        ]),
      ],
      "way/31",
    ).filter((wall) => Math.abs(wall.normal[0]) < 0.5);
    const [a, b] = kinked.filter((wall) => wall.length < 20);
    expect(a?.bays).toBe(b?.bays);
    expect(a?.to).toBeCloseTo(b?.from ?? NaN, 1);

    const round = wallsWithFronts(
      [
        building(
          32,
          { building: "office", "building:levels": "12" },
          Array.from({ length: 36 }, (_, i) => {
            const t = (i / 36) * 2 * Math.PI;
            return [20 * Math.cos(t), 20 * Math.sin(t)] as const;
          }),
        ),
      ],
      "way/32",
    );
    expect(round).toHaveLength(36);
    expect(new Set(round.map((wall) => wall.bays)).size).toBe(1);
    // 125 m around: one front of many bays, not 36 of one each.
    expect(round[0]?.bays).toBeGreaterThan(20);
  });

  // WHY: one house, one front door; and no door in a floor that is up in the
  // air or behind a shop's glass.
  it("puts one door at most, on the ground, not in a shop", () => {
    let doors = 0;
    for (let id = 100; id < 160; id++) {
      const walls = wallsWithFronts(
        [building(id, flats, box(0, 0, 20, 12))],
        `way/${id}`,
      );
      const own = walls.filter((wall) => wall.door);
      expect(own.length).toBeLessThanOrEqual(1);
      for (const wall of own) expect(wall.ground).toBe(FRONT_GROUND.same);
      doors += own.length;
    }
    expect(doors).toBeGreaterThan(20);
    const upper = wallsWithFronts(
      [
        building(
          170,
          { ...flats, min_height: "6", height: "21" },
          box(0, 0, 20, 12),
        ),
      ],
      "way/170",
    );
    expect(upper.length).toBeGreaterThan(0);
    expect(upper.some((wall) => wall.door)).toBe(false);
  });

  // WHY: glass all around a shop and rows of windows in the end wall of a slab
  // are both rare in a street and common in a rule without this one.
  it("keeps shop fronts off the narrow ends, and bares some of them", () => {
    let bare = 0;
    for (let id = 200; id < 260; id++) {
      const walls = wallsWithFronts(
        [building(id, flats, box(0, 0, 40, 11))],
        `way/${id}`,
      );
      const ends = walls.filter((wall) => wall.length < 12);
      expect(walls.length - ends.length).toBe(2);
      for (const end of ends) expect(end.ground).toBe(FRONT_GROUND.same);
      if (ends.length === 0) bare += 1;
    }
    expect(bare).toBeGreaterThan(10);
    expect(bare).toBeLessThan(50);
  });

  // WHY: a stepped front is many short walls. They are the front, not ends.
  it("keeps the windows of a stepped front", () => {
    const stepped: Point[] = [
      [0, 0],
      [30, 0],
      [30, 14],
      [24, 14],
      [24, 11],
      [17, 11],
      [17, 14],
      [8, 14],
      [8, 11],
      [0, 11],
    ];
    for (let id = 300; id < 330; id++) {
      const walls = wallsWithFronts(
        [building(id, flats, stepped)],
        `way/${id}`,
      );
      expect(walls.filter((w) => w.length > 5).length).toBe(7);
    }
  });

  // WHY: on a slope the wall goes down to the lowest ground. A floor counted
  // from there is buried at the other end; the eave is level.
  it("counts floors down from the eave on a slope", () => {
    const [flat, slope] = [
      undefined,
      (p: { lng: number }) => (p.lng - 8) * 9000,
    ].map((ground) =>
      wallsWithFronts(
        [building(41, flats, box(0, 0, 30, 14))],
        "way/41",
        ground,
      ),
    );
    expect(slope?.length).toBeGreaterThan(0);
    expect(slope?.map((w) => [w.bays, w.uppers])).toEqual(
      flat?.map((w) => [w.bays, w.uppers]),
    );
    for (const wall of [...(flat ?? []), ...(slope ?? [])]) {
      expect(wall.top).toBe(wall.uppers);
    }
    // The base goes on below the ground floor, by the rise of the ground.
    expect(slope?.[0]?.foot).toBeLessThan((flat?.[0]?.foot ?? 0) - 0.5);
  });

  // WHY: posts, the thin edge of an open roof, a plate one looks under and the
  // pieces of a lattice tower are walls to the mesher and nothing to live in.
  it("gives nothing to roofs on posts, plates and lattice towers", () => {
    const none = (features: OsmFeature[], key: string): void =>
      expect(wallsWithFronts(features, key)).toEqual([]);
    for (const kind of ["roof", "carport"]) {
      none(
        [building(51, { building: kind, height: "9" }, box(0, 0, 60, 20))],
        "way/51",
      );
    }
    const outline = building(
      61,
      { building: "yes", man_made: "tower", height: "300" },
      box(0, 0, 80, 80),
    );
    const leg = building(
      62,
      { "building:part": "yes", height: "57" },
      box(2, 2, 25, 25),
    );
    const plate = building(
      63,
      { "building:part": "yes", min_height: "57", height: "62", wall: "no" },
      box(5, 5, 60, 60),
    );
    const parts = [outline, leg, plate];
    for (const f of parts) none(parts, featureKey(f));
    // A pillar of a house is a part like any other but has no room in it.
    const house = building(65, flats, box(0, 0, 20, 20));
    const pillar = { "building:part": "yes", height: "14" };
    none([house, building(66, pillar, box(3, 3, 2, 2))], "way/66");
  });

  // WHY: a roof with one slope has walls of two heights under it. Only the
  // level part up to the eave can hold a row of windows.
  it("draws whole floors under a one-sided roof", () => {
    const walls = wallsWithFronts(
      [
        building(
          71,
          { ...flats, "roof:shape": "skillion", "roof:height": "3" },
          box(0, 0, 30, 25),
        ),
      ],
      "way/71",
    );
    expect(walls.length).toBeGreaterThanOrEqual(2);
    for (const wall of walls) expect(wall.uppers).toBe(4);
  });

  // WHY: a tower's floors are only known by the pattern of its own use; the
  // glass of a new office is the pattern most often asked for by name.
  it("uses more than one pattern over a district", () => {
    const seen = new Set<number>();
    for (let id = 400; id < 460; id++) {
      for (const wall of wallsWithFronts(
        [
          building(
            id,
            { building: "office", "building:levels": "12" },
            box(0, 0, 30, 30),
          ),
        ],
        `way/${id}`,
      )) {
        seen.add(wall.pattern);
      }
    }
    expect(seen).toContain(FRONT_PATTERN.curtain);
    expect(seen.size).toBeGreaterThanOrEqual(3);
  });
});
