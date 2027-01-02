import fc from "fast-check";
import { describe, expect, it } from "vitest";

import type { LifePath } from "../mesh/life-paths.js";
import {
  forTravellers,
  lifePose,
  lifeTrack,
  metresAfter,
  onTrack,
} from "./life-track.js";

/** A line of 2 to 12 points with up to 60 m between two, and its stops. */
const pathOf = fc
  .record({
    steps: fc.array(
      fc.tuple(
        fc.double({ min: 1, max: 60, noNaN: true }),
        fc.double({ min: -3, max: 3, noNaN: true }),
      ),
      { minLength: 1, maxLength: 11 },
    ),
    speed: fc.double({ min: 0.3, max: 20, noNaN: true }),
    stops: fc.array(fc.double({ min: 0, max: 1, noNaN: true }), {
      maxLength: 3,
    }),
    seed: fc.nat(1_000_000),
  })
  .map(({ steps, speed, stops, seed }): LifePath => {
    const points = [0, 0, 0, 1.5, 1];
    let [x, z, length] = [0, 0, 0];
    for (const [metres, heading] of steps) {
      x += Math.sin(heading) * metres;
      z -= Math.cos(heading) * metres;
      length += metres;
      points.push(x, 0, z, 1.5, 1);
    }
    return {
      kind: "test",
      points: Float32Array.from(points),
      bothWays: true,
      perKm: 30,
      speed,
      stops: [...stops].map((s) => s * length).sort((a, b) => a - b),
      seed,
    };
  });

describe("a life track", () => {
  // Why this test matters: where a thing is follows from the clock alone, so
  // a jump in this function is a jump on the screen. Nothing may go faster
  // than half above its own speed, back, or off the path.
  it("moves on without a jump, from the start to the end", () => {
    fc.assert(
      fc.property(
        pathOf,
        fc.double({ min: 0, max: 1, noNaN: true }),
        (path, t) => {
          const track = lifeTrack(path);
          const at = t * track.runS;
          const now = metresAfter(track, at);
          const next = metresAfter(track, at + 0.05);
          expect(next).toBeGreaterThanOrEqual(now - 1e-3);
          expect(next - now).toBeLessThan(path.speed * 0.05 * 2.1 + 1e-3);
          expect(metresAfter(track, 0)).toBe(0);
          expect(metresAfter(track, track.runS)).toBeCloseTo(track.lengthM, 1);
        },
      ),
    );
  });

  // Why this test matters: a place off the line is a duck on the meadow.
  it("has every traveller on the path, those who turn at its ends too", () => {
    fc.assert(
      fc.property(
        pathOf,
        fc.double({ min: 0, max: 1e5, noNaN: true }),
        fc.boolean(),
        (path, seconds, turns) => {
          const track = lifeTrack(path);
          const pose = lifePose();
          forTravellers(track, seconds, { turns }, ({ metres }) => {
            expect(metres).toBeGreaterThanOrEqual(-0.01);
            expect(metres).toBeLessThanOrEqual(track.lengthM + 0.01);
            const { x, y, z } = onTrack(track, metres, pose);
            const { middle, radiusM } = track;
            expect(
              Math.hypot(x - middle.x, y - middle.y, z - middle.z),
            ).toBeLessThanOrEqual(radiusM + 0.05);
          });
        },
      ),
    );
  });
});
