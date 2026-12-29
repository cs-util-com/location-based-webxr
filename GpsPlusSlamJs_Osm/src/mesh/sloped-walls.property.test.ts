import fc from "fast-check";
import { describe, expect, it } from "vitest";

import type { OsmFeature } from "../model/osm-feature.js";
import { buildBarriers } from "./barrier-volumes.js";
import { enuFrameAt, type EnuPoint } from "./enu.js";

/**
 * WHY THESE TESTS MATTER. A corner without a number is drawn by nobody and named
 * by nobody: the wall is simply not there. A wall reads the ground at many
 * points, and a source of heights may know none, some or all of them.
 */

const frame = enuFrameAt({ lat: 47, lng: 8 });
type Spot = EnuPoint & { up: number; v: number };
/** What a fold of the ground inside a wall 4 m wide can hide, and two looks. */
const LIMIT_M = 1.5;
const heights = fc.oneof(
  fc.integer({ min: -400, max: 5000 }),
  fc.constantFrom(NaN, Infinity, -Infinity),
);
const tags = fc.constantFrom<Record<string, string>>(
  { barrier: "wall" },
  { barrier: "retaining_wall" },
  { barrier: "city_wall" },
  { barrier: "wall", building: "yes" },
);

describe("a wall over any ground", () => {
  it("keeps its height over the ground all over its top", () => {
    // WHY: corners at the right height are not enough. A triangle that runs
    // over a bend of the ground leaves it by as much as the bend is deep.
    const fold = fc.record({
      degrees: fc.integer({ min: 0, max: 359 }),
      from: fc.integer({ min: -40, max: 40 }),
      slope: fc.integer({ min: -4, max: 4 }).map((tenths) => tenths / 10),
    });
    fc.assert(
      fc.property(
        fc.array(fold, { minLength: 1, maxLength: 3 }),
        fc.integer({ min: 1, max: 4 }),
        fc.integer({ min: -80, max: 80 }),
        fc.integer({ min: 0, max: 359 }),
        (folds, width, corner, heading) => {
          /** Flat, with a slope on the far side of each fold. */
          const ground = ({ x, y }: EnuPoint) =>
            folds.reduce((up, { degrees, from, slope }) => {
              const turn = (degrees * Math.PI) / 180;
              const beyond = x * Math.cos(turn) + y * Math.sin(turn) - from;
              return up + slope * Math.max(0, beyond);
            }, 0);
          // Two arms of 80 m that meet at the origin, `width` metres wide.
          const turn = (heading * Math.PI) / 180;
          const next = turn + (corner * Math.PI) / 180;
          const mid = (turn + next) / 2 + Math.PI / 2;
          const reach = width / Math.cos((next - turn) / 2);
          const away = (angle: number, by: number, p = { x: 0, y: 0 }) => ({
            x: p.x + by * Math.cos(angle),
            y: p.y + by * Math.sin(angle),
          });
          const inner = away(mid, reach);
          const ring = [
            away(turn, -80),
            { x: 0, y: 0 },
            away(next, 80),
            away(next, 80, inner),
            inner,
            away(turn, -80, inner),
          ];
          const wall: OsmFeature = {
            type: "way",
            id: 1,
            tags: { barrier: "city_wall", height: "10" },
            geometry: [...ring, ring[0]!].map((p) => frame.toLatLng(p)),
          };
          const [volume] = buildBarriers([wall], {
            frame,
            groundHeightM: (p) => ground(frame.toEnu(p)),
          });
          const { positions: p, normals, indices } = volume!.mesh;
          let area = 0;
          for (let i = 0; i < indices.length; i += 3) {
            const [a, b, c] = [0, 1, 2].map((k) => {
              const v = 3 * indices[i + k]!;
              return { x: p[v]!, y: -p[v + 2]!, up: p[v + 1]!, v };
            }) as [Spot, Spot, Spot];
            if (normals[a.v + 1]! < 0.5) continue;
            area += ((b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y)) / 2;
            for (let s = 0; s <= 6; s += 1) {
              for (let t = 0; s + t <= 6; t += 1) {
                const mix = (key: "x" | "y" | "up") =>
                  (a[key] * s + b[key] * t + c[key] * (6 - s - t)) / 6;
                const over =
                  mix("up") - ground({ x: mix("x"), y: mix("y") }) - 10;
                expect(Math.abs(over)).toBeLessThan(LIMIT_M);
              }
            }
          }
          // The whole outline is closed, and nothing is covered twice.
          expect(area).toBeCloseTo(160 * width, 0);
        },
      ),
      { numRuns: 200 },
    );
  });

  it("has a number at every corner, and its height somewhere", () => {
    fc.assert(
      fc.property(
        tags,
        fc.array(heights, { minLength: 1, maxLength: 12 }),
        (own, known) => {
          const wall: OsmFeature = {
            type: "way",
            id: 1,
            tags: own,
            // 60 m long and 2 m wide.
            geometry: [
              [0, 0],
              [60, 0],
              [60, 2],
              [0, 2],
              [0, 0],
            ].map(([x, y]) => frame.toLatLng({ x: x!, y: y! })),
          };
          const [volume] = buildBarriers([wall], {
            frame,
            groundHeightM: (p) => {
              const { x } = frame.toEnu(p);
              const at = Math.floor((Math.max(0, x) / 60) * known.length);
              return known[Math.min(at, known.length - 1)]!;
            },
          });
          const { positions } = volume!.mesh;
          expect(positions.every(Number.isFinite)).toBe(true);
          const up = [...positions].filter((_, i) => i % 3 === 1);
          expect(Math.max(...up) - Math.min(...up)).toBeGreaterThanOrEqual(
            volume!.heightM - 1e-2,
          );
        },
      ),
    );
  });
});
