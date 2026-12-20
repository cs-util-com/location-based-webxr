/**
 * Cell-coverage property tests.
 *
 * Why these tests matter:
 * The example tests pin one location and a few hand-built shapes. Real OSM
 * geometry is arbitrary: rings wound either way, features spanning a metre or a
 * kilometre, ways with repeated vertices, polygons at any latitude. These assert
 * the relations that must hold for ALL of that — in particular monotonicity,
 * which is the one an optimisation is most likely to break, and the mode
 * ordering, which is what makes `containmentOverlapping` the right choice rather
 * than merely a choice.
 *
 * @see cell-coverage.ts.md
 */

import { describe, it, expect } from "vitest";
import fc from "fast-check";
import {
  polygonToCellsExperimental,
  POLYGON_TO_CELLS_FLAGS,
  cellToBoundary,
  gridDisk,
  gridDistance,
  latLngToCell,
} from "h3-js";
import { coverCells } from "./cell-coverage.js";
import { AFFORDANCE_RES } from "./resolutions.js";
import type { OsmGeometry, PolygonGeometry } from "../model/osm-geometry.js";
import type { LatLng } from "../model/osm-feature.js";
import { uniformIn } from "../test-utils/uniform-arbitrary.js";

/** Mid-latitude, away from the poles and the antimeridian. */
const positionArb = fc.record({
  lat: uniformIn(-60, 60),
  lng: uniformIn(-170, 170),
});

/** An axis-aligned square of a given size, at a given place. */
function squareAt(
  centre: { lat: number; lng: number },
  metres: number,
): PolygonGeometry {
  const dLat = metres / 2 / 111_320;
  const dLng = dLat / Math.max(0.1, Math.cos((centre.lat * Math.PI) / 180));
  return {
    kind: "polygon",
    rings: [
      [
        { lat: centre.lat - dLat, lng: centre.lng - dLng },
        { lat: centre.lat - dLat, lng: centre.lng + dLng },
        { lat: centre.lat + dLat, lng: centre.lng + dLng },
        { lat: centre.lat + dLat, lng: centre.lng - dLng },
        { lat: centre.lat - dLat, lng: centre.lng - dLng },
      ],
    ],
  };
}

const cellsOf = (g: OsmGeometry) => new Set(coverCells(g).map((c) => c.cell));

/**
 * SCOPED TIMEOUT, and the mechanism behind it is worth stating correctly.
 *
 * These are correctness checks, not latency checks — but vitest's default 5 s
 * per-test budget IS a wall-clock assertion, and this repo has already paid for
 * one of those (a per-chunk cost test failed the cascade at 104 ms against a
 * "generous" 100 ms ceiling). This suite failed the root cascade twice in four
 * runs while passing 31 consecutive standalone runs.
 *
 * **The contention is NOT the cascade running package gates concurrently.**
 * `run-gate.mjs` is a sequential `for (const stage of project.stages)` with
 * fail-fast, and the root project runs one `pnpm --filter <pkg> test` at a time.
 * It comes one level down: vitest forks a worker pool across this package's test
 * files, and a framework build plus a Playwright browser from preceding stages
 * may still be releasing resources. That is a different thing to go looking at
 * if this recurs, which is why the wrong mechanism was worth correcting.
 *
 * Scoped here rather than set package-wide so a genuinely hung test elsewhere
 * still fails in 5 s rather than 30.
 *
 * **Honest caveat:** the failing run's message was never captured, so "timeout
 * under contention" is the best-supported explanation rather than a proven one.
 * A longer budget cannot mask a real counterexample — a failed assertion still
 * fails — so it is safe either way. If it recurs, capture the failure text
 * before doing anything else.
 */
describe("coverage properties", { timeout: 30_000 }, () => {
  it("is MONOTONIC: a bigger square covers everything a smaller one does", () => {
    // The property an optimisation breaks first, and the one that keeps
    // "contained inside" meaningful. If a faster path ever misses a cell the
    // slower path found, this is where it shows up.
    fc.assert(
      fc.property(
        positionArb,
        // Sizes kept small deliberately: a 360 m square at res 13 covers
        // thousands of cells, and 60 runs of that blew the per-test budget
        // under parallel load. The property does not need big shapes — it needs
        // MANY shapes — so the runs buy more than the size would.
        fc.integer({ min: 8, max: 30 }),
        (centre, small) => {
          const inner = cellsOf(squareAt(centre, small));
          const outer = cellsOf(squareAt(centre, small * 3));
          for (const cell of inner) expect(outer.has(cell)).toBe(true);
        },
      ),
      { numRuns: 40 },
    );
  });

  it("respects containmentFull ⊆ containmentCenter ⊆ containmentOverlapping", () => {
    // The relation that makes `containmentOverlapping` the RIGHT mode rather
    // than just the one we picked: it is the widest, so it is the only one that
    // cannot silently drop a cell a feature clips.
    fc.assert(
      fc.property(
        positionArb,
        fc.integer({ min: 10, max: 40 }),
        (centre, size) => {
          const polygon = [
            squareAt(centre, size).rings[0]!.map(
              (p) => [p.lat, p.lng] as [number, number],
            ),
          ];
          const mode = (flag: string) =>
            new Set(polygonToCellsExperimental(polygon, AFFORDANCE_RES, flag));

          const full = mode(POLYGON_TO_CELLS_FLAGS.containmentFull);
          const centres = mode(POLYGON_TO_CELLS_FLAGS.containmentCenter);
          const overlapping = mode(
            POLYGON_TO_CELLS_FLAGS.containmentOverlapping,
          );

          for (const c of full) expect(centres.has(c)).toBe(true);
          for (const c of centres) expect(overlapping.has(c)).toBe(true);
        },
      ),
      { numRuns: 40 },
    );
  });

  it("never returns an empty set for a non-degenerate feature", () => {
    // A feature the index cannot see is a feature nobody is vetoed by. The
    // small-polygon fallback exists for exactly this, and this is what proves it
    // covers the whole size range rather than the one case it was written for.
    fc.assert(
      fc.property(
        positionArb,
        fc.integer({ min: 1, max: 60 }),
        (centre, size) => {
          expect(cellsOf(squareAt(centre, size)).size).toBeGreaterThan(0);
        },
      ),
      { numRuns: 60 },
    );
  });

  it("linestring coverage is contiguous under grid adjacency", () => {
    // The supercover guarantee. A gap anywhere in a road means unscored ground
    // that is indistinguishable from unmapped ground.
    fc.assert(
      fc.property(
        positionArb,
        fc.double({ min: 0.0001, max: 0.0008, noNaN: true }),
        (start, delta) => {
          const cells = [
            ...cellsOf({
              kind: "linestring",
              positions: [
                start,
                { lat: start.lat + delta, lng: start.lng + delta },
              ],
            }),
          ];
          if (cells.length < 2) return;
          for (const cell of cells) {
            const adjacent = cells.some(
              (other) => other !== cell && gridDistance(cell, other) === 1,
            );
            expect(adjacent).toBe(true);
          }
        },
      ),
      { numRuns: 40 },
    );
  });

  it("a point is always covered by exactly its own cell", () => {
    fc.assert(
      fc.property(positionArb, (position) => {
        const cells = [...cellsOf({ kind: "point", position })];
        expect(cells).toEqual([
          latLngToCell(position.lat, position.lng, AFFORDANCE_RES),
        ]);
      }),
    );
  });

  it("results are always duplicate-free and always fraction 1", () => {
    fc.assert(
      fc.property(
        positionArb,
        fc.integer({ min: 5, max: 50 }),
        (centre, size) => {
          const covered = coverCells(squareAt(centre, size));
          expect(new Set(covered.map((c) => c.cell)).size).toBe(covered.length);
          for (const c of covered) expect(c.fraction).toBe(1);
        },
      ),
      { numRuns: 40 },
    );
  });

  it("vertex order does not change the covered set", () => {
    // Ring winding is not normalised anywhere upstream, and OSM contains both
    // orientations. A coverage that depended on winding would score the same
    // building differently depending on how a mapper happened to draw it.
    fc.assert(
      fc.property(
        positionArb,
        fc.integer({ min: 10, max: 45 }),
        (centre, size) => {
          const forward = squareAt(centre, size);
          const reversed: OsmGeometry = {
            kind: "polygon",
            rings: [[...forward.rings[0]!].reverse()],
          };
          expect(cellsOf(reversed)).toEqual(cellsOf(forward));
        },
      ),
      { numRuns: 40 },
    );
  });
});

/** Metres per degree of latitude, and of longitude at the equator. */
const M_PER_DEG = 111_320;

/** How close to a cell's edge a segment may run before either answer is right. */
const GRAZE_M = 0.001;

/** A position `east` and `north` metres away from `from`. */
function moved(from: LatLng, east: number, north: number): LatLng {
  const perDegLng = M_PER_DEG * Math.cos((from.lat * Math.PI) / 180);
  return {
    lat: from.lat + north / M_PER_DEG,
    lng: from.lng + east / perDegLng,
  };
}

/** The same longitude, written within half a turn of `reference`. */
function unwrapped(lng: number, reference: number): number {
  return lng - 360 * Math.round((lng - reference) / 360);
}

/**
 * Whether the segment passes through `cell`, by cutting it to each of the
 * hexagon's half-planes. `margin` metres move every side outward (positive) or
 * inward (negative).
 *
 * Written without the package's own crossing code, so a mistake there cannot
 * hide here.
 */
function segmentCutsCell(
  from: LatLng,
  to: LatLng,
  cell: string,
  margin: number,
): boolean {
  const perDegLng = M_PER_DEG * Math.cos((from.lat * Math.PI) / 180);
  const local = (p: LatLng) => ({
    x: (unwrapped(p.lng, from.lng) - from.lng) * perDegLng,
    y: (p.lat - from.lat) * M_PER_DEG,
  });
  const end = local(to);
  // h3 lists a boundary anticlockwise, so the inside is to the left.
  const corners = cellToBoundary(cell).map(([lat, lng]) => local({ lat, lng }));
  let enter = 0;
  let leave = 1;
  for (let i = 0; i < corners.length; i++) {
    const p = corners[i]!;
    const q = corners[(i + 1) % corners.length]!;
    const length = Math.hypot(q.x - p.x, q.y - p.y);
    const inward = { x: -(q.y - p.y) / length, y: (q.x - p.x) / length };
    // Signed depth inside this side, at the segment's start and along it.
    const depth = -(p.x * inward.x + p.y * inward.y) + margin;
    const slope = end.x * inward.x + end.y * inward.y;
    if (slope === 0) {
      if (depth < 0) return false;
    } else if (slope > 0) {
      enter = Math.max(enter, -depth / slope);
    } else {
      leave = Math.min(leave, -depth / slope);
    }
  }
  return enter <= leave;
}

/** Positions at most half a metre apart along a segment, both ends included. */
function alongSegment(from: LatLng, to: LatLng): LatLng[] {
  const east =
    (unwrapped(to.lng, from.lng) - from.lng) *
    M_PER_DEG *
    Math.cos((from.lat * Math.PI) / 180);
  const north = (to.lat - from.lat) * M_PER_DEG;
  const steps = Math.max(1, Math.ceil(Math.hypot(east, north) / 0.5));
  return Array.from({ length: steps + 1 }, (_, i) =>
    moved(from, (east * i) / steps, (north * i) / steps),
  );
}

/** The cells a line covers and should not, and the ones it should and does not. */
function coverErrors(
  runs: readonly (readonly LatLng[])[],
  covered: ReadonlySet<string>,
): { missed: string[]; extra: string[] } {
  const near = new Set<string>();
  const must = new Set<string>();
  const may = new Set<string>();
  for (const run of runs) {
    for (let i = 1; i < run.length; i++) {
      const from = run[i - 1]!;
      const to = run[i]!;
      const candidates = new Set<string>();
      for (const p of alongSegment(from, to)) {
        candidates.add(latLngToCell(p.lat, p.lng, AFFORDANCE_RES));
      }
      for (const on of [...candidates]) {
        for (const cell of gridDisk(on, 1)) candidates.add(cell);
      }
      for (const cell of candidates) {
        near.add(cell);
        if (segmentCutsCell(from, to, cell, -GRAZE_M)) must.add(cell);
        if (segmentCutsCell(from, to, cell, GRAZE_M)) may.add(cell);
      }
    }
  }
  return {
    missed: [...must].filter((cell) => !covered.has(cell)),
    extra: [...covered].filter((cell) => !near.has(cell) || !may.has(cell)),
  };
}

const EXACT = { missed: [], extra: [] };

describe(
  "a line covers the cells it crosses, and no others",
  {
    timeout: 30_000,
  },
  () => {
    // A road cell the cover misses scores as if no road were there, so it can
    // become a play area; a cell it marks without touching scores as a road.
    const offsetArb = (metres: number) =>
      fc.record({
        east: uniformIn(-metres, metres),
        north: uniformIn(-metres, metres),
      });

    it("holds for a way of several segments, in one run or in two", () => {
      fc.assert(
        fc.property(
          positionArb,
          fc.array(offsetArb(60), { minLength: 3, maxLength: 5 }),
          fc.boolean(),
          (start, offsets, split) => {
            const line = [start];
            for (const { east, north } of offsets) {
              line.push(moved(line.at(-1)!, east, north));
            }
            const runs = split ? [line.slice(0, 2), line.slice(2)] : [line];
            const covered = cellsOf(
              split
                ? { kind: "multilinestring", lines: runs }
                : { kind: "linestring", positions: line },
            );
            // A run of one position has no segment but still covers its own cell.
            const lone = runs.filter((run) => run.length === 1);
            for (const [p] of lone) {
              expect(covered).toContain(
                latLngToCell(p!.lat, p!.lng, AFFORDANCE_RES),
              );
            }
            expect(coverErrors(runs, covered)).toEqual(EXACT);
          },
        ),
        { numRuns: 40 },
      );
    });

    it("holds for a long straight segment", () => {
      fc.assert(
        fc.property(positionArb, offsetArb(1500), (start, { east, north }) => {
          const line = [start, moved(start, east, north)];
          const covered = cellsOf({ kind: "linestring", positions: line });
          expect(coverErrors([line], covered)).toEqual(EXACT);
        }),
        { numRuns: 8 },
      );
    });

    it("holds for a segment along a cell's edge, with no gap in it", () => {
      fc.assert(
        fc.property(
          positionArb,
          fc.nat({ max: 5 }),
          uniformIn(0, 40),
          (position, side, beyondM) => {
            const boundary = cellToBoundary(
              latLngToCell(position.lat, position.lng, AFFORDANCE_RES),
            );
            const [lat, lng] = boundary[side % boundary.length]!;
            const [lat2, lng2] = boundary[(side + 1) % boundary.length]!;
            const reach = 1 + beyondM / 4;
            const line = [
              { lat, lng },
              {
                lat: lat + (lat2 - lat) * reach,
                lng: lng + (lng2 - lng) * reach,
              },
            ];
            const covered = cellsOf({ kind: "linestring", positions: line });
            expect(coverErrors([line], covered)).toEqual(EXACT);
            for (const p of alongSegment(line[0]!, line[1]!)) {
              const onACoveredCell = [...covered].some((cell) =>
                segmentCutsCell(p, p, cell, GRAZE_M),
              );
              expect(onACoveredCell).toBe(true);
            }
          },
        ),
        { numRuns: 40 },
      );
    });

    it("holds for a segment that begins or ends on a cell's side", () => {
      // WHY: rounding can put such an end outside the cell h3 names for it, and
      // a walk from there would find nothing.
      fc.assert(
        fc.property(
          positionArb,
          fc.nat({ max: 5 }),
          uniformIn(0.05, 0.95),
          offsetArb(40),
          fc.boolean(),
          (position, side, share, { east, north }, turned) => {
            const boundary = cellToBoundary(
              latLngToCell(position.lat, position.lng, AFFORDANCE_RES),
            );
            const [lat, lng] = boundary[side % boundary.length]!;
            const [lat2, lng2] = boundary[(side + 1) % boundary.length]!;
            const on = {
              lat: lat + (lat2 - lat) * share,
              lng: lng + (lng2 - lng) * share,
            };
            const line = [on, moved(on, east, north)];
            if (turned) line.reverse();
            const covered = cellsOf({ kind: "linestring", positions: line });
            expect(coverErrors([line], covered)).toEqual(EXACT);
          },
        ),
        { numRuns: 300 },
      );
    });

    it("holds across the antimeridian, written either way", () => {
      const west = { lat: -16.8, lng: 179.9995 };
      const east = { lat: -16.7995, lng: -179.9995 };
      for (const line of [
        [west, east],
        [east, west],
        [west, { lat: east.lat, lng: east.lng + 360 }],
      ]) {
        const covered = cellsOf({ kind: "linestring", positions: line });
        expect(coverErrors([line], covered)).toEqual(EXACT);
      }
    });
  },
);
