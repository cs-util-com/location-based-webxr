/**
 * WHY THESE TESTS MATTER. The tower of a suspension bridge was a solid slab,
 * and the road ran into it on one face and out of the other. The map has no
 * tag for the opening, but it has the road: these tests hold that the road
 * passes through the tower, and that nothing else is cut open.
 */

import fc from "fast-check";
import { describe, expect, it } from "vitest";

import type { LatLng, OsmFeature } from "../model/osm-feature.js";
import { uniformIn } from "../test-utils/uniform-arbitrary.js";
import { withBridgeDecks } from "./bridge-decks.js";
import { buildBuildings } from "./buildings.js";
import { enuFrameAt } from "./enu.js";
import type { MeshData } from "./mesh-data.js";

const frame = enuFrameAt({ lat: 37, lng: -122 });
type Points = readonly (readonly [number, number])[];
let id = 0;
const way = (tags: Record<string, string>, points: Points): OsmFeature => ({
  type: "way",
  id: ++id,
  tags,
  geometry: points.map(([x, y]) => frame.toLatLng({ x, y })),
});
/** The banks lie at 40 m, the water 40 m under them. */
const DECK_M = 40;
const river = (p: LatLng): number =>
  Math.abs(frame.toEnu(p).x) < 300 ? 0 : DECK_M;
const road = (y = 0, tags: Record<string, string> = {}, toX = 400) =>
  way({ highway: "primary", lanes: "2", bridge: "yes", layer: "1", ...tags }, [
    [-400, y],
    [toX, y],
  ]);
const SLAB: Points = [
  [-8, -20],
  [8, -20],
  [8, 20],
  [-8, 20],
  [-8, -20],
];
const tower = (tags: Record<string, string> = {}, plan = SLAB) =>
  way(
    { building: "yes", "bridge:support": "pylon", height: "100", ...tags },
    plan,
  );

type Vec = readonly [number, number, number];
/** The triangles of a mesh in ENU metres, height last. */
function trianglesOf({ positions: p, indices }: MeshData): Vec[][] {
  const at = (i: number): Vec => [p[3 * i]!, -p[3 * i + 2]!, p[3 * i + 1]!];
  return Array.from({ length: indices.length / 3 }, (_, t) =>
    [0, 1, 2].map((k) => at(indices[3 * t + k]!)),
  );
}
const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec, b: Vec): Vec => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a: Vec, b: Vec): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/**
 * The faces the line from `from` along `dir` meets, nearest first: -1 for one
 * that looks at the eye, 1 for one seen from behind.
 */
function hits(mesh: MeshData, from: Vec, dir: Vec): number[] {
  const found = trianglesOf(mesh).flatMap(([a, b, c]) => {
    const [ab, ac] = [sub(b!, a!), sub(c!, a!)];
    const n = cross(ab, ac);
    const facing = dot(n, dir);
    if (Math.abs(facing) < 1e-9) return [];
    const t = dot(sub(a!, from), n) / facing;
    const p: Vec = [
      from[0] + t * dir[0],
      from[1] + t * dir[1],
      from[2] + t * dir[2],
    ];
    const inside = [
      [a!, b!],
      [b!, c!],
      [c!, a!],
    ].every(([q, r]) => dot(cross(sub(r!, q!), sub(p, q!)), n) >= 0);
    return t > 0 && inside ? [{ t, side: Math.sign(facing) }] : [];
  });
  return found.sort((a, b) => a.t - b.t).map(({ side }) => side);
}
/** What a traveller along the road meets at `y` and `z`. */
const along = (mesh: MeshData, y: number, z: number): number[] =>
  hits(mesh, [-200, y, z], [1, 0.00013, 0.00017]);

/** Six times the volume inside; negative or wrong when a face is turned. */
const volumeOf = (mesh: MeshData): number =>
  trianglesOf(mesh).reduce((s, [a, b, c]) => s + dot(a!, cross(b!, c!)), 0) / 6;

function built(all: readonly OsmFeature[], of: OsmFeature): MeshData {
  const ground = withBridgeDecks({ frame, groundHeightM: river }, all);
  const volume = buildBuildings(all, { ...ground, inventedRoofs: true }).find(
    (v) => v.feature === `${of.type}/${of.id}`,
  );
  expect(volume).toBeDefined();
  return volume!.mesh;
}

describe("a bridge tower that a road runs through", () => {
  it("is open from face to face over the deck, closed below and above", () => {
    const t = tower();
    const mesh = built([t, road()], t);
    for (const y of [-3, 0, 3]) expect(along(mesh, y, 45)).toEqual([]);
    expect(along(mesh, 0, 80)).toEqual([]);
    // Masonry under the deck, in both legs and in the head.
    expect(along(mesh, 0, 30)).toHaveLength(2);
    expect(along(mesh, 0, 95)).toHaveLength(2);
    for (const y of [-15, 15]) expect(along(mesh, y, 45)).toHaveLength(2);
  });

  it("has every face of the passage turned into it", () => {
    const t = tower();
    const mesh = built([t, road()], t);
    // From the middle of the passage: to each side, up and down, the first
    // face met looks at the eye (its normal runs against the line).
    const eye: Vec = [0.1, 0.2, 60];
    for (const y of [1, -1]) {
      expect(hits(mesh, eye, [0.001, y, 0.002])[0]).toBe(-1);
    }
    expect(hits(mesh, eye, [0.001, 0.002, 1])[0]).toBe(-1);
    expect(hits(mesh, eye, [0.001, 0.002, -1])[0]).toBe(-1);
  });

  it("has one opening per road, with a leg between them", () => {
    const t = tower();
    const mesh = built([t, road(-9), road(9)], t);
    expect(along(mesh, -9, 50)).toEqual([]);
    expect(along(mesh, 9, 50)).toEqual([]);
    expect(along(mesh, 0, 50)).toHaveLength(2);
  });

  it("has one opening for lanes that lie side by side", () => {
    const t = tower();
    const mesh = built([t, road(-4), road(4)], t);
    for (const y of [-4, 0, 4]) expect(along(mesh, y, 50)).toEqual([]);
  });

  it("keeps a leg on each side when the road is as wide as the tower", () => {
    const narrow: Points = SLAB.map(([x, y]) => [x, y / 5]);
    const t = tower({}, narrow);
    const mesh = built([t, road()], t);
    expect(along(mesh, 0, 50)).toEqual([]);
    for (const y of [-3.5, 3.5]) expect(along(mesh, y, 50)).toHaveLength(2);
  });

  it("is open when the road is mapped in two ways that meet in the tower", () => {
    const t = tower();
    const tags = { highway: "primary", lanes: "2", bridge: "yes", layer: "1" };
    const west = way(tags, [
      [-400, 0],
      [2, 0],
    ]);
    const east = way(tags, [
      [2, 0],
      [400, 0],
    ]);
    expect(along(built([t, west, east], t), 0, 50)).toEqual([]);
  });

  it("is open for a railway as for a road", () => {
    const t = tower();
    const rail = road(0, { highway: "", railway: "rail" });
    delete (rail.tags as Record<string, string>)["highway"];
    expect(along(built([t, rail], t), 0, 50)).toEqual([]);
  });

  it("stays as it was where nothing shows an opening", () => {
    const solid = (t: OsmFeature, ...others: OsmFeature[]) => {
      const mesh = built([t, ...others], t);
      const alone = built([t], t);
      expect([...mesh.positions]).toEqual([...alone.positions]);
      expect([...mesh.indices]).toEqual([...alone.indices]);
    };
    solid(tower(), road(40)); // passes beside it
    solid(tower(), road(0, {}, 2)); // ends in it
    solid(tower({ height: "44" }), road()); // hardly over the deck
    solid(tower({ "bridge:support": "abutment" }), road());
    const house = tower();
    delete (house.tags as Record<string, string>)["bridge:support"];
    solid(house, road()); // no tower of a bridge
    solid(
      tower(),
      way({ highway: "primary" }, [
        [-400, 0],
        [400, 0],
      ]),
    ); // on the ground
    solid(tower({ min_height: "60" }), road()); // a crosspiece over the road
  });

  it("does not take a low pier on a steep bank for a tower", () => {
    // The walls of a building on a slope are longer by the relief under it.
    // That is no height over the deck: a 9 m pier was cut open by it.
    const bank: Points = SLAB.map(([x, y]) => [x + 300, y]);
    const pier = tower({ "bridge:support": "pier", height: "9" }, bank);
    const mesh = built([pier, road()], pier);
    expect([...mesh.positions]).toEqual([...built([pier], pier).positions]);
  });

  it("cuts exactly the passage from any footprint, whatever the order", () => {
    // A footprint with buttresses is concave: a cut that is wrong by one wall or
    // one turned face changes the volume the mesh encloses.
    fc.assert(
      fc.property(
        uniformIn(0.5, 5),
        uniformIn(-10, 10),
        uniformIn(0, Math.PI),
        (notch, y, turn) => {
          const plan: Points = [
            [-8, -20],
            [8, -20],
            [8, -6],
            [8 - notch, -5],
            [8 - notch, 7],
            [8, 6],
            [8, 20],
            [-8, 20],
            [-8, 3],
            [notch - 8, 2],
            [notch - 8, -9],
            [-8, -9.5],
            [-8, -20],
          ];
          const turned = (points: Points): Points =>
            points.map(([px, py]) => [
              px * Math.cos(turn) - py * Math.sin(turn),
              px * Math.sin(turn) + py * Math.cos(turn),
            ]);
          const t = tower({}, turned(plan));
          const deck = way(road().tags, [
            ...turned([
              [-400, y],
              [400, y],
            ]),
          ]);
          const mesh = built([t, deck], t);
          const reversed = built([deck, t], t);
          expect([...reversed.positions]).toEqual([...mesh.positions]);
          const whole = built([t], t);
          // The floor of a building is not drawn: seen from the origin of the
          // frame it adds nothing, lying at height 0.
          const taken = volumeOf(whole) - volumeOf(mesh);
          // The same passage, measured by lines across the tower.
          let open = 0;
          const stepM = 0.05;
          const inPlan = (ring: Points, px: number, py: number) => {
            let inside = false;
            for (let i = 0; i + 1 < ring.length; i += 1) {
              const [[ax, ay], [bx, by]] = [ring[i]!, ring[i + 1]!];
              if (ay > py !== by > py)
                if (px < ax + ((py - ay) / (by - ay)) * (bx - ax))
                  inside = !inside;
            }
            return inside;
          };
          const { from, to, floorM, topM } = passageSeen(mesh, turn, y);
          for (let py = from + stepM / 2; py < to; py += stepM)
            for (let px = -8 + stepM / 2; px < 8; px += stepM)
              if (inPlan(plan, px, py)) open += stepM * stepM;
          const expected = open * (topM - floorM);
          expect(Math.abs(taken - expected) / expected).toBeLessThan(0.02);
        },
      ),
      { numRuns: 12 },
    );
  });
});

/** The extents of the passage at `y`, found by looking around in it. */
function passageSeen(mesh: MeshData, turn: number, y: number) {
  const dir = (x: number, v: number): Vec => [
    x * Math.cos(turn) - v * Math.sin(turn),
    x * Math.sin(turn) + v * Math.cos(turn),
    0,
  ];
  const eye = dir(0.1, y);
  const nearest = (d: Vec): number => {
    let best = Infinity;
    for (const [a, b, c] of trianglesOf(mesh)) {
      const n = cross(sub(b!, a!), sub(c!, a!));
      const facing = dot(n, d);
      if (Math.abs(facing) < 1e-6) continue;
      const from: Vec = [eye[0], eye[1], 60.3];
      const t = dot(sub(a!, from), n) / facing;
      const p: Vec = [
        from[0] + t * d[0],
        from[1] + t * d[1],
        from[2] + t * d[2],
      ];
      const inside = [
        [a!, b!],
        [b!, c!],
        [c!, a!],
      ].every(([q, r]) => dot(cross(sub(r!, q!), sub(p, q!)), n) >= -1e-6);
      if (t > 0 && inside) best = Math.min(best, t);
    }
    return best;
  };
  return {
    from: y - nearest(dir(0, -1)),
    to: y + nearest(dir(0, 1)),
    topM: 60.3 + nearest([0, 0, 1]),
    floorM: 60.3 - nearest([0, 0, -1]),
  };
}
