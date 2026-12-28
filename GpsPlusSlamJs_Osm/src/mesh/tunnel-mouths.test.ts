/**
 * WHY THESE TESTS MATTER. A tunnel is not drawn, so a street that led into one
 * stopped with a round end on bare ground, as if somebody had forgotten the
 * rest. What marks the mouth is invented, so it must stand only where a street
 * really goes under, open towards it, and not as a gate in a flat field.
 */

import { describe, expect, it } from "vitest";

import {
  featureKey,
  type LatLng,
  type OsmFeature,
} from "../model/osm-feature.js";
import { enuFrameAt } from "./enu.js";
import type { MeshData } from "./mesh-data.js";
import { buildTunnelMouths } from "./tunnel-mouths.js";

const frame = enuFrameAt({ lat: 34, lng: -118 });
type Points = readonly (readonly [number, number])[];
let id = 0;
const way = (tags: Record<string, string>, points: Points): OsmFeature => ({
  type: "way",
  id: ++id,
  tags,
  geometry: points.map(([x, y]) => frame.toLatLng({ x, y })),
});
const ROAD = { highway: "secondary", width: "8" };
const TUNNEL = { ...ROAD, tunnel: "yes", layer: "-1" };
/** A street from the west that goes under at x = 0 and stays there. */
const street = way(ROAD, [
  [-100, 0],
  [0, 0],
]);
const tunnel = (tags: Record<string, string> = TUNNEL) =>
  way(tags, [
    [0, 0],
    [100, 0],
  ]);

const x = (p: LatLng): number => frame.toEnu(p).x;
/** A hill of 10 m that begins at the mouth. */
const HILL = (p: LatLng): number => 5 + Math.min(10, Math.max(0, x(p)));
const FLAT = (_p: LatLng): number => 5;
const mouthsOf = (
  all: readonly OsmFeature[],
  groundHeightM = HILL,
  beyond: readonly OsmFeature[] = [],
) => buildTunnelMouths(all, { frame, groundHeightM }, beyond);

/** The box round a mesh: east, up and north. */
function boxOf({ positions }: MeshData) {
  const of = (axis: number, sign = 1) =>
    Array.from(
      { length: positions.length / 3 },
      (_, i) => sign * positions[3 * i + axis]!,
    );
  const span = (v: number[]) => [Math.min(...v), Math.max(...v)] as const;
  return { x: span(of(0)), up: span(of(1)), y: span(of(2, -1)) };
}

describe("where a street goes into a hill", () => {
  it("stands a gate with a dark opening as wide as the street", () => {
    const dug = tunnel();
    const [mouth, ...more] = mouthsOf([street, dug]);
    expect(more).toEqual([]);
    expect(mouth!.feature).toBe(featureKey(dug));
    const dark = boxOf(mouth!.dark);
    // UPRIGHT AND ACROSS the street, from its ground to over a truck.
    expect(dark.x[1] - dark.x[0]).toBeLessThan(0.01);
    expect(dark.y[0]).toBeCloseTo(-4.5, 1);
    expect(dark.y[1]).toBeCloseTo(4.5, 1);
    expect(dark.up[0]).toBeLessThanOrEqual(5);
    expect(dark.up[1]).toBeCloseTo(10, 1);
    const frameBox = boxOf(mouth!.frame);
    expect(frameBox.y[0]).toBeLessThan(dark.y[0]);
    expect(frameBox.y[1]).toBeGreaterThan(dark.y[1]);
    expect(frameBox.up[1]).toBeGreaterThan(dark.up[1]);
    // It reaches into the hill, not back over the street.
    expect(frameBox.x[0]).toBeGreaterThan(-0.1);
    expect(frameBox.x[1]).toBeGreaterThan(1);
  });

  it("opens towards the street from both ends of the tunnel", () => {
    const beyond = way(ROAD, [
      [100, 0],
      [200, 0],
    ]);
    const ridge = (p: LatLng): number =>
      5 + Math.max(0, Math.min(10, x(p), 100 - x(p)));
    const mouths = mouthsOf([street, tunnel(), beyond], ridge);
    const facing = mouths.map(({ dark }) => Math.sign(dark.normals[0]!));
    expect(facing).toEqual([-1, 1]);
  });

  it("winds every face as its normal says", () => {
    // A FACE THE WRONG WAY ROUND is culled: the gate would have a hole.
    for (const ground of [HILL, FLAT]) {
      for (const { frame: gate, dark } of mouthsOf(
        [street, tunnel()],
        ground,
      )) {
        for (const { positions: p, normals: n, indices } of [gate, dark]) {
          for (let t = 0; t < indices.length; t += 3) {
            const [a, b, c] = [0, 1, 2].map((k) => 3 * indices[t + k]!) as [
              number,
              number,
              number,
            ];
            const u = [0, 1, 2].map((k) => p[b + k]! - p[a + k]!);
            const v = [0, 1, 2].map((k) => p[c + k]! - p[a + k]!);
            const cross = [0, 1, 2].map(
              (k) =>
                u[(k + 1) % 3]! * v[(k + 2) % 3]! -
                u[(k + 2) % 3]! * v[(k + 1) % 3]!,
            );
            const dot = cross.reduce((sum, w, k) => sum + w * n[a + k]!, 0);
            expect(dot).toBeGreaterThan(0);
          }
        }
      }
    }
  });
});

describe("where a street goes under on flat ground", () => {
  it("lies a dark ramp between low walls, and no gate", () => {
    const [mouth] = mouthsOf([street, tunnel()], FLAT);
    const dark = boxOf(mouth!.dark);
    expect(dark.up[1] - dark.up[0]).toBeLessThan(0.01);
    expect(dark.up[0]).toBeGreaterThan(5);
    expect(dark.x[0]).toBeCloseTo(0, 1);
    expect(dark.x[1]).toBeCloseTo(10, 1);
    expect(boxOf(mouth!.frame).up[1]).toBeLessThan(6.5);
  });

  it("lies on ground that rises a little", () => {
    // LEVEL, its end would be under the ground.
    const [mouth] = mouthsOf([street, tunnel()], (p) => 5 + 0.1 * x(p));
    const { up } = boxOf(mouth!.dark);
    expect(up[1] - up[0]).toBeCloseTo(1, 2);
  });

  it("lies no ramp on a street or track over the tunnel", () => {
    // AN UNDERPASS IS MAPPED FROM KERB TO KERB, so ten metres into it lie on
    // the street it passes under: dark, and with walls across the lanes.
    const across = (tags: Record<string, string>, at: number) =>
      way(tags, [
        [at, -50],
        [at, 50],
      ]);
    const rampsUnder = (...over: OsmFeature[]) =>
      mouthsOf([street, tunnel(), ...over], FLAT).length;
    expect(rampsUnder(across(ROAD, 5))).toBe(0);
    expect(rampsUnder(across({ railway: "tram" }, 9))).toBe(0);
    // ITS EDGE, 4 m from its middle, is still under the wall at the far end.
    expect(rampsUnder(across(ROAD, 13))).toBe(0);
    // One that begins at the mouth and runs on over the tunnel.
    expect(rampsUnder(tunnel(ROAD))).toBe(0);
    // Held by the next map cell only.
    expect(mouthsOf([street, tunnel()], FLAT, [across(ROAD, 5)])).toEqual([]);
  });

  it("keeps its ramp beside a street, under a bridge and under a path", () => {
    const over = (tags: Record<string, string>, at: number) =>
      way(tags, [
        [at, -50],
        [at, 50],
      ]);
    for (const other of [
      over(ROAD, 20),
      over(ROAD, 0),
      over({ ...ROAD, bridge: "yes", layer: "1" }, 5),
      over({ highway: "footway" }, 5),
      over({ highway: "steps" }, 5),
      over({ ...TUNNEL, layer: "-2" }, 5),
      way(ROAD, [
        [-50, 9],
        [50, 9],
      ]),
    ]) {
      expect(mouthsOf([street, tunnel(), other], FLAT)).toHaveLength(1);
    }
  });

  it("lies two ramps only where the tunnel is as long as both", () => {
    // SHORTER, the end wall of one stands on the other.
    const through = (lengthM: number, groundHeightM: typeof FLAT) => {
      const points = [-100, 0, lengthM, lengthM + 100].map((at) => [at, 0]);
      const part = (tags: Record<string, string>, i: number) =>
        way(tags, points.slice(i, i + 2) as unknown as Points);
      const all = [part(ROAD, 0), part(TUNNEL, 1), part(ROAD, 2)];
      return mouthsOf(all, groundHeightM).length;
    };
    expect(through(20, FLAT)).toBe(0);
    expect(through(21, FLAT)).toBe(2);
    // GATES STAND UPRIGHT and need no such room.
    const ridge = (p: LatLng) => 5 + (x(p) > 4 && x(p) < 16 ? 10 : 0);
    expect(through(20, ridge)).toBe(2);
    // THE FIRST PIECE of a longer tunnel has one ramp, however short it is.
    const piece = way(TUNNEL, [
      [0, 0],
      [12, 0],
    ]);
    const rest = way(TUNNEL, [
      [12, 0],
      [100, 0],
    ]);
    expect(mouthsOf([street, piece, rest], FLAT)).toHaveLength(1);
  });

  it("stands a gate whatever runs over it", () => {
    // UPRIGHT AT THE MOUTH it takes no room from the street on the hill.
    const over = way(ROAD, [
      [5, -50],
      [5, 50],
    ]);
    expect(mouthsOf([street, tunnel(), over])).toHaveLength(1);
  });

  it("stands a gate at a passage under a house", () => {
    const house = way({ building: "yes" }, [
      [1, -20],
      [40, -20],
      [40, 20],
      [1, 20],
      [1, -20],
    ]);
    const [mouth] = mouthsOf([street, tunnel(), house], FLAT);
    expect(boxOf(mouth!.dark).up[1]).toBeCloseTo(10, 1);
  });
});

describe("what gets no mouth", () => {
  it("is all that is no road or track into a tunnel", () => {
    const next = way(TUNNEL, [
      [100, 0],
      [200, 0],
    ]);
    const path = { highway: "footway", tunnel: "yes" };
    const none: OsmFeature[][] = [
      // Tunnel meets tunnel under the ground.
      [tunnel(), next],
      // Nothing leads to it (yet).
      [tunnel()],
      [street, tunnel(path)],
      [street, tunnel({ ...ROAD, tunnel: "building_passage" })],
      [street, tunnel({ ...ROAD })],
      // A track that a street only touches, and a culvert.
      [street, tunnel({ railway: "rail", tunnel: "yes" })],
      [street, tunnel({ waterway: "stream", tunnel: "culvert" })],
      // Shorter than its own two ramps.
      [
        street,
        way(TUNNEL, [
          [0, 0],
          [6, 0],
        ]),
      ],
    ];
    for (const all of none) expect(mouthsOf(all)).toEqual([]);
  });

  it("is anything over ground that is not known", () => {
    expect(mouthsOf([street, tunnel()], () => Number.NaN)).toEqual([]);
    expect(buildTunnelMouths([street, tunnel()], { frame })).toEqual([]);
  });

  it("marks a railway's tunnel too", () => {
    const rail = { railway: "rail" };
    const track = way(rail, [
      [-100, 0],
      [0, 0],
    ]);
    const dug = tunnel({ ...rail, tunnel: "yes", layer: "-2" });
    expect(mouthsOf([track, dug])).toHaveLength(1);
  });
});
