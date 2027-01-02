import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  BOX,
  FRAME,
  groundOf,
  nodeOf,
  trianglesOf,
  wayOf,
} from "../test-utils/enu-features.js";
import { addLaneLines } from "./lane-lines.js";
import { NearDetailBuilder } from "./near-details.js";
import { roadGroundIndex } from "./road-surface.js";
import { buildRoads, roadWidthM } from "./roads.js";

const spot = fc.tuple(
  fc.integer({ min: -200, max: 200 }),
  fc.integer({ min: -200, max: 200 }),
);
const tagsArb = fc.constantFrom<Record<string, string>>(
  { highway: "primary", lanes: "4" },
  { highway: "motorway", lanes: "3", maxspeed: "120" },
  { highway: "secondary", "cycleway:both": "lane", lanes: "2" },
  {
    highway: "tertiary",
    oneway: "-1",
    lanes: "3",
    "turn:lanes": "left|through|right",
    "lanes:bus": "1",
  },
  { highway: "residential", junction: "roundabout" },
);

describe("addLaneLines, for any streets", () => {
  // Why this test matters: one NaN deletes a whole draw call in three.js
  // without an error, and paint under its road is not seen at all.
  it("paints finite faces that look up, over their road and within it", () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.tuple(tagsArb, fc.array(spot, { minLength: 2, maxLength: 5 })),
          {
            minLength: 1,
            maxLength: 4,
          },
        ),
        fc.double({ min: 0, max: 6, noNaN: true }),
        (ways, highM) => {
          const streets = ways.map(([tags, points], i) =>
            wayOf(i + 1, tags, points),
          );
          const lights = ways.map(([, points], i) =>
            nodeOf(100 + i, { highway: "traffic_signals" }, points[0]!),
          );
          const options = {
            frame: FRAME,
            groundHeightM: groundOf(
              (x, y) => highM * Math.sin(x / 40) * Math.cos(y / 50),
            ),
          };
          const out = new NearDetailBuilder();
          addLaneLines(out, [...streets, ...lights], {
            ...options,
            box: BOX,
            roadLiftM: 0.08,
            line: 0xffffff,
          });
          const surface = roadGroundIndex(buildRoads(streets, options));
          const widest = Math.max(
            ...streets.map(({ tags }) => roadWidthM(tags)),
          );
          for (const { corners, up } of trianglesOf(out.build())) {
            expect(up).toBeGreaterThanOrEqual(0);
            for (const { x, y, h } of corners) {
              expect(Number.isFinite(x + y + h)).toBe(true);
              // Round a sharp bend a corner may lie a hair beside the mitre.
              const on = surface.heightsAt({ x, y });
              expect(h).toBeGreaterThan(
                on.length === 0 ? -Infinity : Math.min(...on) + 0.08,
              );
            }
            expect(
              Math.hypot(
                corners[0].x - corners[1].x,
                corners[0].y - corners[1].y,
              ),
            ).toBeLessThan(48 + 3 * widest);
          }
        },
      ),
      { numRuns: 60 },
    );
  });
});
