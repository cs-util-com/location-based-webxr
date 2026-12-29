import fc from "fast-check";
import { describe, expect, it } from "vitest";

import type { LatLng, OsmFeature } from "../model/osm-feature.js";
import {
  withBridgeDecks,
  waysAtBridges,
  bridgeWaysBeyond,
} from "./bridge-decks.js";
import { buildRampWalls } from "./bridge-ramps.js";
import { enuFrameAt } from "./enu.js";

/**
 * WHY THESE TESTS MATTER. A terrain model has no quay wall and no embankment,
 * so tracks fell by metres right behind a bridge, or a bridge started metres
 * under the tracks that lead to it. The rule that mends it moves ways on land,
 * and so it can also raise a street that is truly steep, or leave a step, or
 * draw a track in the air.
 */

const frame = enuFrameAt({ lat: 47, lng: 8 });
const at = (x: number, y = 0): LatLng => frame.toLatLng({ x, y });
type Way = Extract<OsmFeature, { type: "way" }>;
type Points = readonly (readonly [number, number])[];
let id = 0;
const way = (tags: Record<string, string>, points: Points): Way => ({
  type: "way",
  id: ++id,
  tags,
  geometry: points.map(([x, y]) => at(x, y)),
});
const TRACK = { railway: "rail" };
const TRAM = { railway: "tram" };
const ROAD = { highway: "residential" };

/** Land at 10 m; `low` metres less from `from` on, a river between 0 and 100. */
const quay =
  (from: number, low = 3) =>
  (position: LatLng): number => {
    const { x } = frame.toEnu(position);
    if (x > 0.1 && x < 99.9) return 0;
    return x > from && x <= 0.1 ? 10 - low : 10;
  };
const bridge = (tags: Record<string, string>): Way =>
  way({ ...tags, bridge: "yes" }, [
    [0, 0],
    [100, 0],
  ]);
const far = (tags: Record<string, string>): Way =>
  way(tags, [
    [100, 0],
    [200, 0],
  ]);
const near = (tags: Record<string, string>): Way =>
  way(tags, [
    [-200, 0],
    [0, 0],
  ]);
const settledOn = (all: readonly OsmFeature[], groundHeightM = quay(-10)) => {
  const ground = withBridgeDecks({ frame, groundHeightM }, all);
  return {
    ground,
    height: (feature: OsmFeature, x: number, y = 0): number =>
      (ground.heightFor?.(feature) ?? groundHeightM)(at(x, y)),
  };
};

describe("the end of a bridge", () => {
  it("is as high as the track that leads to it needs", () => {
    // THE FAULT: the track at 10 m fell to 7 m in the last ten metres.
    const all = [near(TRACK), bridge(TRACK), far(TRACK)];
    const { height } = settledOn(all);
    // The last ground at 10 m is at most a piece of 12 m before the drop.
    expect(height(all[1]!, 0)).toBeGreaterThan(9.1);
    expect(height(all[1]!, 0)).toBeLessThanOrEqual(9.61);
    expect(height(all[0]!, 0)).toBeCloseTo(height(all[1]!, 0), 6);
  });

  it("holds the way behind it over a hollow, and lets it down by its slope", () => {
    // The ground is at 10 m at the bridge and at 6 m from ten metres off.
    const hollow = (position: LatLng): number => {
      const { x } = frame.toEnu(position);
      if (x > 0.1 && x < 99.9) return 0;
      return x < -10 && x > -190 ? 6 : 10;
    };
    for (const [tags, slope] of [
      [TRACK, 0.04],
      [TRAM, 0.08],
      [ROAD, 0.15],
    ] as const) {
      const all = [near(tags), bridge(tags), far(tags)];
      const { height } = settledOn(all, hollow);
      expect(height(all[0]!, -20)).toBeCloseTo(10 - 20 * slope, 1);
      const end = -4 / slope;
      expect(height(all[0]!, end - 13)).toBeCloseTo(6, 1);
    }
  });

  it("stays where it was on ground a way can follow", () => {
    const gentle = (position: LatLng): number => {
      const { x } = frame.toEnu(position);
      return x > 0.1 && x < 99.9 ? 0 : 10 - 0.03 * Math.abs(x);
    };
    const all = [near(TRACK), bridge(TRACK), far(TRACK)];
    const { ground, height } = settledOn(all, gentle);
    expect(height(all[1]!, 0)).toBeCloseTo(10, 6);
    expect(ground.heightFor?.(all[0]!)).toBeUndefined();
    expect(buildRampWalls(all, ground)).toEqual([]);
  });

  it("says nothing of a street that is steep farther off", () => {
    // A hill of 20 m begins 60 m before the bridge.
    const hill = (position: LatLng): number => {
      const { x } = frame.toEnu(position);
      if (x > 0.1 && x < 99.9) return 0;
      return x < -60 ? 30 : 10;
    };
    const all = [near(ROAD), bridge(ROAD), far(ROAD)];
    const { ground, height } = settledOn(all, hill);
    expect(height(all[1]!, 0)).toBe(10);
    expect(ground.heightFor?.(all[0]!)).toBeUndefined();
  });

  it.each([
    [{ railway: "funicular" }],
    [{ railway: "monorail" }],
    [{ railway: "narrow_gauge", rack: "von_roll" }],
  ] as Record<string, string>[][])("asks nothing of %o", (tags) => {
    // They climb as they like: a funicular would raise a bridge by 40 m, and
    // a rack railway of 19 % stood on walls of 75 m.
    const all = [near(tags), bridge(ROAD), far(ROAD)];
    expect(settledOn(all).height(all[1]!, 0)).toBeCloseTo(7, 6);
  });

  it("goes on through a short stretch of land to the next bridge", () => {
    // Between two bridges the higher of both lines counts.
    const all = [
      near(TRACK),
      bridge(TRACK),
      way(TRACK, [
        [100, 0],
        [130, 0],
      ]),
      way({ ...TRACK, bridge: "yes" }, [
        [130, 0],
        [200, 0],
      ]),
      way(TRACK, [
        [200, 0],
        [300, 0],
      ]),
    ];
    const islet = (position: LatLng): number => {
      const { x } = frame.toEnu(position);
      if (x < 0.1) return 10;
      if (x >= 199.9) return 12;
      return x >= 99.9 && x < 130.1 ? 4 : 0;
    };
    const { height } = settledOn(all, islet);
    expect(height(all[2]!, 100)).toBeCloseTo(12 - 0.04 * 100, 1);
    expect(height(all[2]!, 130)).toBeCloseTo(12 - 0.04 * 70, 1);
  });
});

describe("what meets a raised way", () => {
  const hollow = (position: LatLng): number => {
    const { x, y } = frame.toEnu(position);
    if (x > 0.1 && x < 99.9) return 0;
    return x < -10 || Math.abs(y) > 10 ? 6 : 10;
  };

  it("meets it at the same height, and goes down from there", () => {
    const track = way(TRACK, [
      [-200, 0],
      [-24, 0],
      [0, 0],
    ]);
    const crossing = way(ROAD, [
      [-24, -100],
      [-24, 0],
      [-24, 100],
    ]);
    const all = [track, crossing, bridge(TRACK), far(TRACK)];
    const { height } = settledOn(all, hollow);
    expect(height(crossing, -24, 0)).toBeCloseTo(height(track, -24), 6);
    expect(height(crossing, -24, 0)).toBeGreaterThan(9);
    expect(height(crossing, -24, 12)).toBeCloseTo(
      height(track, -24) - 0.15 * 12,
      1,
    );
    expect(height(crossing, -24, 60)).toBe(6);
  });

  it("stays on the ground where it only passes", () => {
    const passing = way(ROAD, [
      [-24, -100],
      [-24, 100],
    ]);
    const all = [near(TRACK), passing, bridge(TRACK), far(TRACK)];
    const { ground } = settledOn(all, hollow);
    expect(ground.heightFor?.(passing)).toBeUndefined();
  });

  it("stands on walls that reach the ground on both sides", () => {
    const all = [near(TRACK), bridge(TRACK), far(TRACK)];
    const { ground } = settledOn(all, hollow);
    const [walls, ...others] = buildRampWalls(all, ground);
    expect(others).toEqual([]);
    const { positions, normals, indices } = walls!.mesh;
    let out = 0;
    for (let t = 0; t < indices.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => {
        const i = 3 * indices[t + k]!;
        return [...positions.slice(i, i + 3)];
      }) as [number[], number[], number[]];
      const [u, v] = [b, c].map((p) => p.map((value, i) => value - a[i]!)) as [
        number[],
        number[],
      ];
      const face = [
        u[1]! * v[2]! - u[2]! * v[1]!,
        u[2]! * v[0]! - u[0]! * v[2]!,
        u[0]! * v[1]! - u[1]! * v[0]!,
      ];
      const n = 3 * indices[t]!;
      // SEEN FROM OUTSIDE: the face, its normal and the side it is on agree.
      expect(
        face[0]! * normals[n]! + face[2]! * normals[n + 2]!,
      ).toBeGreaterThan(0);
      // Of a side wall, not of one across an end.
      const isSide = Math.abs(normals[n + 2]!) > 0.9;
      expect(isSide && normals[n + 2]! * a[2]! <= 0).toBe(false);
      if (isSide) out += 1;
    }
    expect(out).toBeGreaterThan(8);
    const ys = [...positions].filter((_, i) => i % 3 === 1);
    const xs = [...positions].filter((_, i) => i % 3 === 0);
    // From the ground up to the track, and none where it lies on the ground.
    expect(Math.min(...ys)).toBeCloseTo(5.5, 1);
    expect(Math.max(...ys)).toBeCloseTo(10, 1);
    expect(Math.min(...xs)).toBeGreaterThan(-125);
  });

  it("lies on the ground at both its edges where it does not rise", () => {
    // THE FAULT: the whole street lay as level as its middle line, so its
    // lower edge hung in the air for hundreds of metres.
    const slanted = (position: LatLng): number =>
      hollow(position) + 0.2 * frame.toEnu(position).y;
    const beside = way(ROAD, [
      [-200, 9],
      [0, 9],
    ]);
    const all = [
      near(ROAD),
      beside,
      bridge(ROAD),
      way({ ...ROAD, bridge: "yes" }, [
        [0, 9],
        [100, 9],
      ]),
      far(ROAD),
    ];
    const { ground, height } = settledOn(all, slanted);
    for (const y of [-3, 3]) {
      expect(height(all[0]!, -100, y)).toBeCloseTo(6 + 0.2 * y, 3);
      expect(height(all[0]!, -12, y)).toBeGreaterThan(6.9);
    }
    // Nor is there a strip or a wall in the air.
    const strips = [all[0]!, beside].flatMap(
      (one) => ground.surfaceFor?.(one) ?? [],
    );
    expect(strips.length).toBeGreaterThan(0);
    const corners = [
      ...strips,
      ...[all[0]!, beside].flatMap((one) => ground.wallsFor?.(one) ?? []),
    ].flat();
    expect(Math.min(...corners.map(({ x }) => x))).toBeGreaterThan(-60);
    // The outermost ones meet the ground.
    const first = Math.min(...corners.map(({ x }) => x));
    for (const { x, y, height: top } of corners) {
      if (x > first + 0.1) continue;
      expect(top).toBeLessThan(6 + 0.2 * y + 0.01);
    }
  });

  it("closes the gap between two tracks and has no wall there", () => {
    const beside = way(TRACK, [
      [-200, 4.5],
      [0, 4.5],
    ]);
    const over = way({ ...TRACK, bridge: "yes" }, [
      [0, 4.5],
      [100, 4.5],
    ]);
    const all = [near(TRACK), beside, bridge(TRACK), over, far(TRACK)];
    const { ground } = settledOn(all, hollow);
    expect(ground.surfaceFor?.(all[0]!).length).toBeGreaterThan(0);
    for (const { mesh } of buildRampWalls(all, ground)) {
      const sides = [...mesh.normals].filter(
        (value, i) => i % 3 === 2 && Math.abs(value) > 0.9,
      );
      expect(new Set(sides.map(Math.sign)).size).toBe(1);
    }
  });
});

describe("tracks that meet near a bridge", () => {
  it("keep their beds over the surface that joins them", () => {
    // THE FAULT: three tracks end at three heights, and the strip from the
    // first to the third covered the one between, metres before a station.
    const track = (y: number) =>
      way({ ...TRACK, bridge: "yes" }, [
        [0, y],
        [100, y],
      ]);
    const onLand = (y: number) =>
      way(TRACK, [
        [-60, y],
        [0, y],
      ]);
    // The middle one lies in both others' beds.
    const rows = [0, 1.4, 2.8];
    const bridges = rows.map(track);
    const all = [...bridges, ...rows.map(onLand)];
    const uneven = (position: LatLng): number => {
      const { x, y } = frame.toEnu(position);
      return x > 0.1 ? 0 : Math.abs(y - 1.4) < 0.5 ? 9.4 : 10;
    };
    const { ground, height } = settledOn(all, uneven);
    const middle = bridges[1]!;
    let seen = 0;
    for (const feature of all) {
      for (const corners of ground.surfaceFor?.(feature) ?? []) {
        for (const { x, y, height: surface } of corners) {
          if (x < 0 || Math.abs(y - 1.4) > 1.45) continue;
          expect(surface).toBeLessThanOrEqual(height(middle, x, 1.4) + 1e-6);
          seen += 1;
        }
      }
    }
    expect(seen).toBeGreaterThan(20);
  });
});

describe("cells that load one after the other", () => {
  it("raise a way alike, whichever knows the bridge", () => {
    // One cell has the bridge and the way behind it, the other the way alone.
    const [track, onward] = [
      way(TRACK, [
        [-60, 0],
        [0, 0],
      ]),
      way(TRACK, [
        [-300, 0],
        [-60, 0],
      ]),
    ];
    const deck = bridge(TRACK);
    const hollow = (position: LatLng): number =>
      frame.toEnu(position).x < -10 ? 6 : 10;
    const cells = [
      [track, deck, far(TRACK)],
      [onward, track],
    ];
    const lists = cells.map((cell) => waysAtBridges(cell));
    const beyond = bridgeWaysBeyond(lists);
    const [one, two] = cells.map((cell, i) => {
      const isKnown = (key: string) =>
        cell.some((f) => `${f.type}/${f.id}` === key);
      return settledOn([...cell, ...beyond(lists[i]!, isKnown)], hollow);
    });
    for (const x of [-5, -20, -47, -60]) {
      expect(two!.height(track, x)).toBe(one!.height(track, x));
    }
    expect(one!.height(track, -47)).toBeGreaterThan(7.9);
    expect(two!.height(onward, -70)).toBeGreaterThan(6.9);
  });

  it("raise a way alike through a chain of bridges", () => {
    // THE FAULT: what holds the second bridge's far end was not handed over,
    // so the cell with the way alone left it a metre under the first bridge.
    const line = (tags: Record<string, string>, from: number, to: number) =>
      way({ ...TRACK, ...tags }, [
        [from, 0],
        [to, 0],
      ]);
    const over = { bridge: "yes" };
    const onLand = line({}, -200, 0);
    const all = [
      onLand,
      line(over, 0, 50),
      line({}, 50, 70),
      line(over, 70, 130),
      line({}, 130, 300),
    ];
    const bank = (position: LatLng): number =>
      frame.toEnu(position).x > 129.9 ? 17 : 10;
    const cells = [all, [onLand]];
    const lists = cells.map((cell) => waysAtBridges(cell));
    const isKnown = (key: string) => key === `way/${onLand.id}`;
    const ways = bridgeWaysBeyond(lists)(lists[1]!, isKnown);
    expect(settledOn(all, bank).height(onLand, 0)).toBeCloseTo(11.8, 1);
    expect(settledOn([onLand, ...ways], bank).height(onLand, 0)).toBe(
      settledOn(all, bank).height(onLand, 0),
    );
    // Nor does it get back what it has.
    expect(new Set(ways)).toEqual(new Set(all.slice(1)));
  });

  it("find the same heights in any order", () => {
    const grounds = fc.array(fc.double({ min: 0, max: 8, noNaN: true }), {
      minLength: 40,
      maxLength: 40,
    });
    fc.assert(
      fc.property(grounds, fc.constantFrom(TRACK, TRAM, ROAD), (g, tags) => {
        const rough = (position: LatLng): number => {
          const { x } = frame.toEnu(position);
          return g[Math.min(39, Math.max(0, Math.floor((x + 200) / 10)))]!;
        };
        // WITH A BRANCH at the bridge's end, and one behind it.
        const branch = (x: number) =>
          way(ROAD, [
            [x, 0],
            [x - 30, 80],
          ]);
        const onLand = way(tags, [
          [-200, 0],
          [-24, 0],
          [0, 0],
        ]);
        const all = [onLand, bridge(tags), far(tags), branch(0), branch(-24)];
        const [a, b] = [all, [...all].reverse()].map((of) => {
          const { height } = settledOn(of, rough);
          return all.flatMap((feature, i) =>
            [0, 1, 2, 3].map((k) =>
              i < 3
                ? height(feature, [-200, 0, 100][i]! + 24 * k + 7)
                : height(feature, [0, -24][i - 3]! - 7.5 * k, 20 * k),
            ),
          );
        });
        a!.forEach((value, i) => expect(value).toBeCloseTo(b![i]!, 3));
      }),
      { numRuns: 60 },
    );
  });
});
