import {
  cellToBoundary,
  cellsToMultiPolygon,
  gridDisk,
  isPentagon,
  latLngToCell,
} from "h3-js";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { AREA_RIM_REACH_M, buildAreaTiles } from "./area-tiles.js";
import { enuFrameAt, type EnuPoint } from "./enu.js";

/**
 * WHY THESE TESTS MATTER. The score decides an area's shape, so it can be any
 * connected set of cells: one tile wide, with holes, touching itself. The
 * outline and the tiles are drawn from the two distances alone, and a wrong
 * triangle or index shows up as a gap or a spike only at the place that has
 * that shape.
 */

/**
 * Origins in all four quarters of the globe. The cells lie up to about 100 m
 * around it, so points on both sides of the frame's zero are in every run.
 */
const originArb = fc.record({
  lat: fc.double({ min: -70, max: 70, noNaN: true }),
  lng: fc.double({ min: -179, max: 179, noNaN: true }),
});

/** A connected set: each pick adds one neighbour of a cell already in it. */
const areaArb = fc
  .record({
    origin: originArb,
    picks: fc.array(fc.tuple(fc.nat(), fc.nat({ max: 5 })), { maxLength: 60 }),
  })
  .map(({ origin, picks }) => {
    const start = latLngToCell(origin.lat, origin.lng, 13);
    const cells = [start];
    const held = new Set(cells);
    for (const [of, side] of picks) {
      const next = gridDisk(cells[of % cells.length]!, 1)[side + 1];
      if (next === undefined || held.has(next)) continue;
      held.add(next);
      cells.push(next);
    }
    return { origin, cells };
  })
  .filter(({ cells }) => !cells.some(isPentagon));

const build = ({
  origin,
  cells,
}: {
  origin: { lat: number; lng: number };
  cells: string[];
}) => {
  const frame = enuFrameAt(origin);
  const outline = cellsToMultiPolygon(cells).map((polygon) =>
    polygon.map((ring) => ring.map(([lat, lng]) => ({ lat, lng }))),
  );
  const rings = outline.flat().map((ring) => ring.map((p) => frame.toEnu(p)));
  return { frame, rings, tiles: buildAreaTiles({ cells, outline }, { frame }) };
};

/** Metres from `p` to the segment a-b, by its foot point. */
const toSegment = (p: EnuPoint, a: EnuPoint, b: EnuPoint): number => {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const length = Math.hypot(dx, dy);
  if (length === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  const along = ((p.x - a.x) * dx + (p.y - a.y) * dy) / length;
  if (along <= 0) return Math.hypot(p.x - a.x, p.y - a.y);
  if (along >= length) return Math.hypot(p.x - b.x, p.y - b.y);
  return Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx) / length;
};

/** Twice the area of a triangle seen from above, positive when it faces up. */
const doubled = (positions: Float32Array, [a, b, c]: number[]): number => {
  const [ax, az] = [positions[a! * 3]!, positions[a! * 3 + 2]!];
  const [ux, uz] = [positions[b! * 3]! - ax, positions[b! * 3 + 2]! - az];
  const [vx, vz] = [positions[c! * 3]! - ax, positions[c! * 3 + 2]! - az];
  return uz * vx - ux * vz;
};

describe("the tiles of any connected area", () => {
  // WHY THIS TEST MATTERS: the search looks into one square of a grid only. A
  // segment missing from it would leave a piece of the outline undrawn.
  it("knows every point's distance to the nearest edge, up to the reach", () => {
    fc.assert(
      fc.property(areaArb, (area) => {
        const { rings, tiles } = build(area);
        for (let i = 0; i < tiles.positions.length / 3; i++) {
          const p = {
            x: tiles.positions[i * 3]!,
            y: -tiles.positions[i * 3 + 2]!,
          };
          let nearest = AREA_RIM_REACH_M;
          for (const ring of rings) {
            ring.forEach((a, k) => {
              const b = ring[(k + 1) % ring.length]!;
              nearest = Math.min(nearest, toSegment(p, a, b));
            });
          }
          expect(Math.abs(tiles.edges[i * 2]! - nearest)).toBeLessThan(1e-3);
        }
      }),
      { numRuns: 100 },
    );
  });

  // WHY THIS TEST MATTERS: a gap or an overlap between tiles changes the sum,
  // and so does a tile drawn in a hole.
  it("covers exactly the area of its cells", () => {
    fc.assert(
      fc.property(areaArb, (area) => {
        const { frame, tiles } = build(area);
        let cells = 0;
        for (const cell of area.cells) {
          const ring = cellToBoundary(cell).map(([lat, lng]) =>
            frame.toEnu({ lat, lng }),
          );
          ring.forEach((a, k) => {
            const b = ring[(k + 1) % ring.length]!;
            cells += a.x * b.y - b.x * a.y;
          });
        }
        let drawn = 0;
        for (let t = 0; t < tiles.indices.length; t += 3) {
          drawn += doubled(tiles.positions, [...tiles.indices.slice(t, t + 3)]);
        }
        // Shared corners may move by 1 cm, which the edge of the sum forgives.
        expect(Math.abs(drawn / Math.abs(cells) - 1)).toBeLessThan(1e-3);
      }),
      { numRuns: 200 },
    );
  });

  // WHY THIS TEST MATTERS: one index out of range or one NaN deletes the whole
  // draw without an error, and a triangle facing down is a hole in the area.
  it("has valid indices, finite values and only triangles that face up", () => {
    fc.assert(
      fc.property(areaArb, (area) => {
        const { positions, edges, indices, triangleCount } = build(area).tiles;
        const points = positions.length / 3;
        expect(edges).toHaveLength(points * 2);
        expect(indices).toHaveLength(triangleCount * 3);
        expect(triangleCount).toBeGreaterThanOrEqual(area.cells.length * 6);
        expect(positions.every(Number.isFinite)).toBe(true);
        expect(edges.every(Number.isFinite)).toBe(true);
        expect(indices.every((index) => index < points)).toBe(true);
        for (let t = 0; t < indices.length; t += 3) {
          expect(
            doubled(positions, [...indices.slice(t, t + 3)]),
          ).toBeGreaterThan(0);
        }
      }),
      { numRuns: 200 },
    );
  });
});
