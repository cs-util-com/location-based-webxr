import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { beatAt, loopAt, newLoop, upAt } from "./bird-flight.js";

const seed = fc.nat(1_000_000);
const seconds = fc.double({ min: 0, max: 50_000, noNaN: true });
const radius = fc.double({ min: 1, max: 100, noNaN: true });
const speed = fc.double({ min: 0.1, max: 12, noNaN: true });

describe("a bird's loop", () => {
  // Why this test matters: the worker looked for houses inside the circle
  // only, so a bird outside of it flies through one.
  it("never leaves its circle", () => {
    fc.assert(
      fc.property(seed, radius, speed, seconds, (s, r, v, t) => {
        const { x, z } = loopAt(s, r, v, t, newLoop());
        expect(Math.hypot(x, z)).toBeLessThanOrEqual(r);
      }),
    );
  });

  // Why this test matters: a bird that looks elsewhere than it flies slides,
  // and one that is twice as fast as it should be looks like a toy.
  it("flies where it looks, at about its speed", () => {
    fc.assert(
      fc.property(seed, radius, speed, fc.nat(1000), (s, r, v, t) => {
        const dt = (0.001 * r) / v;
        const a = loopAt(s, r, v, t, newLoop());
        const b = loopAt(s, r, v, t + dt, newLoop());
        const way = Math.hypot(b.x - a.x, b.z - a.z);
        expect(way / dt).toBeLessThan(1.8 * v);
        expect(way / dt).toBeGreaterThan(0.3 * v);
        const along =
          (Math.sin(a.heading) * (b.x - a.x) -
            Math.cos(a.heading) * (b.z - a.z)) /
          way;
        expect(along).toBeGreaterThan(0.99);
      }),
    );
  });
});

describe("a flock that sits and flies", () => {
  // Why this test matters: a step here is a pigeon that jumps 13 m up.
  it("goes up and down without a jump", () => {
    fc.assert(
      fc.property(seed, seed, seconds, (flock, bird, t) => {
        const now = upAt(flock, bird, t);
        expect(now).toBeGreaterThanOrEqual(0);
        expect(now).toBeLessThanOrEqual(1);
        expect(Math.abs(upAt(flock, bird, t + 0.05) - now)).toBeLessThan(0.02);
      }),
    );
  });

  // Why this test matters: most of a square's pigeons are seen on it. A flock
  // that is always up, or never, is not one.
  it("is down for more than half of the time and up for a part of it", () => {
    for (let flock = 0; flock < 20; flock += 1) {
      const ups = Array.from({ length: 600 }, (_, t) => upAt(flock, 1, t));
      const down = ups.filter((up) => up === 0).length / ups.length;
      expect(down).toBeGreaterThan(0.45);
      expect(down).toBeLessThan(0.9);
      expect(Math.max(...ups)).toBe(1);
    }
  });
});

describe("the beat of the wings", () => {
  // Why this test matters: a gull glides most of the time. This is what makes
  // it a gull from afar.
  it("is a share of the time that grows with how busy the bird is", () => {
    const shareOf = (busy: number): number => {
      let sum = 0;
      for (let t = 0; t < 4000; t += 1) sum += beatAt(3, busy, t / 2);
      return sum / 4000;
    };
    expect(shareOf(0.12)).toBeLessThan(0.2);
    expect(shareOf(0.38)).toBeGreaterThan(0.15);
    expect(shareOf(0.38)).toBeLessThan(0.5);
    expect(shareOf(0.9)).toBeGreaterThan(0.85);
  });
});
