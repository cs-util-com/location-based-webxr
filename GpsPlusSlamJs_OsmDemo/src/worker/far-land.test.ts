/**
 * The land around the city's ground, read through a made-up height source
 * and built into its mesh.
 *
 * Why these tests matter: the ring stands beside the ground the city is on.
 * A gap between the two shows the sky through the land, an overlap flickers,
 * and a height made up for a missing tile is a cliff that looks like land.
 */

import { describe, expect, it } from "vitest";
import {
  enuFrameAt,
  gridOffsets,
  withOuterHeights,
  outerPoints,
  type ElevationProvider,
  type EnuPoint,
  type HeightfieldData,
} from "osm-h3";

import { FAR_LAND, readFarLand } from "./far-land.js";
import type { FarLandMesh } from "./far-land-mesh.js";
import { OUTER_RING } from "./outer-heights.js";

const ORIGIN = { lat: 49.4, lng: 8.7 };
const FRAME = enuFrameAt(ORIGIN);
const CENTRE = { x: 96, y: -48 };
const DATUM = 110;
/** A ring of the shipped spacing that ends sooner, for speed. */
const RING = { ...FAR_LAND, extentM: 10_944 };

const hills = ({ x, y }: EnuPoint): number =>
  200 + 60 * Math.sin(x / 900) + 40 * Math.cos(y / 700);

/** The ground as the worker holds it: 12 m posts inside, 48 m out to its end. */
function groundOf(heightAt: (p: EnuPoint) => number): HeightfieldData {
  const side = 401;
  const near: HeightfieldData = {
    heights: Float32Array.from({ length: side * side }, (_, i) =>
      heightAt({
        x: CENTRE.x + (i % side) * 12 - 2400,
        y: CENTRE.y + Math.floor(i / side) * 12 - 2400,
      }),
    ),
    side,
    extentM: 2400,
    centreEnu: CENTRE,
    datum: DATUM,
    hasData: true,
    total: side * side,
    reliefM: 200,
    nearReliefM: 200,
    missing: 0,
  };
  return withOuterHeights(
    near,
    OUTER_RING,
    outerPoints(near, OUTER_RING).map(heightAt),
  );
}

function source(heightAt: (p: EnuPoint) => number | undefined) {
  const asked: number[] = [];
  const provider: ElevationProvider = {
    sourceId: "made-up",
    attribution: "",
    elevationAt: (positions) => {
      asked.push(positions.length);
      return Promise.resolve(
        positions.map((position) => heightAt(FRAME.toEnu(position))),
      );
    },
  };
  return { provider, asked };
}

const vertex = (mesh: FarLandMesh, i: number): number[] => [
  ...mesh.positions.subarray(i * 3, i * 3 + 3),
];

/** What the worker would answer, with the shorter ring. */
const read = (
  provider: ElevationProvider,
  ground: HeightfieldData | undefined,
) => readFarLand(provider, FRAME, ground, undefined, RING);

/** Twice the area of every triangle as seen from above, signed. */
function areas(mesh: FarLandMesh, from = 0, to = mesh.indices.length) {
  const out: number[] = [];
  for (let i = from; i < to; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => vertex(mesh, mesh.indices[i + k]!));
    out.push(
      (b![0]! - a![0]!) * (c![1]! - a![1]!) -
        (b![1]! - a![1]!) * (c![0]! - a![0]!),
    );
  }
  return out;
}

/** The sides that only one triangle has, as pairs of vertices. */
function openSides(mesh: FarLandMesh): [number, number][] {
  const seen = new Map<string, [number, number]>();
  for (let i = 0; i < mesh.indices.length; i += 3) {
    for (let k = 0; k < 3; k += 1) {
      const a = mesh.indices[i + k]!;
      const b = mesh.indices[i + ((k + 1) % 3)]!;
      // A neighbour walks the shared side the other way round.
      if (!seen.delete(`${b}/${a}`)) seen.set(`${a}/${b}`, [a, b]);
    }
  }
  return [...seen.values()];
}

describe("readFarLand", () => {
  // WHY: the whole point of the ring's inner edge. Any other height there is
  // a slit through which the sky shines, all round the city.
  it("takes every post of the ground's edge with its height", async () => {
    const ground = groundOf(hills);
    // A far source 20 m too high: the edge must still be the ground's.
    const { provider } = source((p) => hills(p) + 20);
    const mesh = (await read(provider, ground))!;
    const lines = gridOffsets(ground);
    const last = ground.side - 1;
    const want = new Set<string>();
    for (let i = 0; i <= last; i += 1) {
      for (const [col, row] of [
        [i, 0],
        [i, last],
        [0, i],
        [last, i],
      ] as const) {
        const height = ground.heights[row * ground.side + col]! - DATUM;
        want.add([lines[col]!, lines[row]!, height].map(Math.fround).join(" "));
      }
    }
    const inner = new Set(
      openSides(mesh)
        .flat()
        .map((i) => vertex(mesh, i))
        .filter(([x, y]) => Math.max(Math.abs(x!), Math.abs(y!)) < 6000)
        .map((at) => at.join(" ")),
    );
    expect(inner).toEqual(want);
    expect(mesh.centreEnu).toEqual(CENTRE);
    expect(mesh.datum).toBe(DATUM);
  });

  // WHY: a hole shows the sky, an overlap flickers as the camera turns.
  // Every triangle facing up, the areas adding up to the ring's, and no open
  // side but on the two edges rule out both.
  it("covers the ring once, from the ground's edge to its own", async () => {
    const coast = (p: EnuPoint) => (p.x < 9000 ? hills(p) : 0);
    const { provider } = source(coast);
    const mesh = (await read(provider, groundOf(coast)))!;
    const each = areas(mesh);
    expect(Math.min(...each)).toBeGreaterThan(0);
    expect(each.reduce((a, b) => a + b, 0) / 2).toBeCloseTo(
      (RING.extentM * 2) ** 2 - (OUTER_RING.extentM * 2) ** 2,
      -1,
    );
    const reach = openSides(mesh).map(([a, b]) => {
      const [p, q] = [vertex(mesh, a), vertex(mesh, b)];
      if (p[0] === q[0]) return Math.abs(p[0]!);
      return p[1] === q[1] ? Math.abs(p[1]!) : "aslant";
    });
    expect(new Set(reach)).toEqual(new Set([OUTER_RING.extentM, RING.extentM]));
  });

  // WHY: one tile that failed would otherwise stand as a hole or a cliff;
  // today's view has neither.
  it("gives nothing when one height is missing", async () => {
    const { provider } = source((p) =>
      p.x > 10_000 && p.y > 10_000 ? undefined : hills(p),
    );
    expect(await read(provider, groundOf(hills))).toBeUndefined();
  });

  // WHY: ground that ends at 2400 m (its own far tiles failed) leaves a
  // trench before the ring; and no tile may be asked for then.
  it("asks for nothing without ground to its edge", async () => {
    const { provider, asked } = source(hills);
    const full = groundOf(hills);
    const { fine: _fine, ...plain } = full;
    const short = { ...plain, side: 401, extentM: 2400 };
    expect(await read(provider, undefined)).toBeUndefined();
    expect(await read(provider, short)).toBeUndefined();
    expect(await read(provider, { ...full, hasData: false })).toBeUndefined();
    expect(asked).toEqual([]);
  });

  // WHY: green hills at sea level are the first thing a coast would show.
  // The harbour's -1 m is as much sea as the open water's 0.
  it("draws the sea apart from the land, with the shore between", async () => {
    const coast = ({ x }: EnuPoint) => (x < 9000 ? 30 : x < 10_000 ? -1 : 0);
    const { provider } = source(coast);
    const mesh = (await read(provider, groundOf(coast)))!;
    const eastOf = (from: number, to: number): number[] =>
      [...mesh.indices.subarray(from, to)].map((i) => vertex(mesh, i)[0]!);
    const shore = 9000 - CENTRE.x;
    const land = eastOf(0, mesh.landIndices);
    const sea = eastOf(mesh.landIndices, mesh.indices.length);
    expect(land.reduce((a, b) => Math.max(a, b))).toBeLessThan(shore + 192);
    expect(sea.reduce((a, b) => Math.min(a, b))).toBeGreaterThan(shore - 192);
  });

  // WHY: behind dikes a whole country lies at -2 m. It must not be flooded,
  // while the sea beside it still is one.
  it("keeps land below the sea as land", async () => {
    const polders = ({ x, y }: EnuPoint) => (x > 9000 ? 0 : y > 0 ? -4 : -2);
    const { provider } = source(polders);
    const mesh = (await read(provider, groundOf(polders)))!;
    const sea = [...mesh.indices.subarray(mesh.landIndices)];
    expect(sea.length).toBeGreaterThan(0);
    const west = Math.min(...sea.map((i) => vertex(mesh, i)[0]!));
    expect(west).toBeGreaterThan(8500);
  });

  // WHY: a lone post at 0 m (a marsh, a pixel) would be a blue speck on the
  // land, and specks flicker at that distance.
  it("leaves a lone low post as land", async () => {
    const { provider } = source((p) =>
      Math.abs(p.x - CENTRE.x - 9600) < 10 &&
      Math.abs(p.y - CENTRE.y - 9600) < 10
        ? 0
        : 50,
    );
    const mesh = (await read(
      provider,
      groundOf(() => 50),
    ))!;
    expect(mesh.landIndices).toBe(mesh.indices.length);
  });

  // WHY: flat land must be lit as flat land; a normal of any other length or
  // direction shades the ring differently from the ground beside it.
  it("gives the shipped ring, its flat land with normals straight up", async () => {
    const { provider } = source(() => 50);
    const mesh = (await readFarLand(
      provider,
      FRAME,
      groundOf(() => 50),
    ))!;
    expect(mesh.extentM).toBe(FAR_LAND.extentM);
    for (let i = 0; i < mesh.normals.length; i += 3) {
      if (mesh.normals[i] !== 0 || mesh.normals[i + 2] !== 1) {
        expect.fail(`normal ${i / 3} is not up`);
      }
    }
  });
});
