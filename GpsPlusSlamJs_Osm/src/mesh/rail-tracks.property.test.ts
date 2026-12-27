import fc from "fast-check";
import { describe, expect, it } from "vitest";

import type { OsmFeature } from "../model/osm-feature.js";
import { enuFrameAt } from "./enu.js";
import { buildRailTracks, railGaugeM } from "./rail-tracks.js";
import { pedestrianAreaLiftM, roadMarkingLiftM } from "./roads.js";

/**
 * WHY THESE PROPERTIES MATTER. The tracks share one draw call with the roads,
 * so one corner that is not finite, or far away, deletes or covers a whole
 * chunk. The map gives points twice, lines that turn back and a gauge in
 * words. The order of the heights is what keeps a street a street where a
 * track crosses it, and a caller may set the step it is built on.
 */
const FRAME = enuFrameAt({ lat: 50.94, lng: 6.96 });

const track = (
  points: readonly (readonly [number, number])[],
  gauge?: string,
): OsmFeature => ({
  type: "way",
  id: 1,
  tags: { railway: "rail", ...(gauge === undefined ? {} : { gauge }) },
  geometry: points.map(([x, y]) => FRAME.toLatLng({ x: x / 10, y: y / 10 })),
});

const tenths = fc.integer({ min: -600, max: 600 });
const oneWay = fc.array(fc.tuple(tenths, tenths), { maxLength: 8 });
/** Also lines that run back over themselves, point for point. */
const line = fc.oneof(
  oneWay,
  oneWay.map((points) => [...points, ...[...points].reverse()]),
);
const gauge = fc.oneof(
  fc.string(),
  fc.integer({ min: -5000, max: 50_000 }).map(String),
);

describe("rail track properties", () => {
  it("keep every corner finite and near the line, on any line, gauge and ground", () => {
    fc.assert(
      fc.property(
        line,
        gauge,
        fc.constantFrom(0, 0.2, 2, Number.NaN, Number.POSITIVE_INFINITY),
        (points, mapped, steepness) => {
          const gaugeM = railGaugeM({ gauge: mapped });
          expect(gaugeM).toBeGreaterThanOrEqual(0.3);
          expect(gaugeM).toBeLessThanOrEqual(3);
          const parts = buildRailTracks([track(points, mapped)], {
            frame: FRAME,
            groundHeightM: (p) =>
              steepness * Math.sin(FRAME.toEnu(p).x / 5) * 5,
          });
          // Half the widest bed, reaching out to twice that at a corner.
          const reach = 60 + gaugeM + 1.6 + 0.01;
          for (const { mesh } of parts) {
            for (let i = 0; i < mesh.positions.length; i += 3) {
              const [x, up, z] = mesh.positions.subarray(i, i + 3);
              expect(Number.isFinite(up)).toBe(true);
              expect(Math.abs(x!)).toBeLessThan(reach);
              expect(Math.abs(z!)).toBeLessThan(reach);
            }
          }
        },
      ),
    );
  });

  it("keep the bed under the squares and the rails over the paint, at any step", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 50 }), (millimetres) => {
        const rankStepM = millimetres / 1000;
        const liftOf = (tags: Record<string, string>, part: string) =>
          buildRailTracks(
            [
              {
                ...track([
                  [0, 0],
                  [500, 0],
                ]),
                tags,
              },
            ],
            { frame: FRAME, rankStepM },
          ).find((p) => p.part === part)!.mesh.positions[1]!;
        const paint = roadMarkingLiftM(rankStepM);
        expect(liftOf({ railway: "rail" }, "bed")).toBeLessThan(
          pedestrianAreaLiftM(rankStepM) - 0.005,
        );
        expect(liftOf({ railway: "tram" }, "rails")).toBeGreaterThan(
          paint + 0.005,
        );
        expect(liftOf({ railway: "rail" }, "rails")).toBeGreaterThan(
          paint + 0.005,
        );
      }),
    );
  });
});
