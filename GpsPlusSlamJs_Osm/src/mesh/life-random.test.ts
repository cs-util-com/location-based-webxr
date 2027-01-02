import { describe, expect, it } from "vitest";

import { enuFrameAt } from "./enu.js";
import { gridPlaces, LIFE_SEEDS, lifeRandom, seedOfId } from "./life-random.js";

const BOX = { minX: -400, minY: -400, maxX: 400, maxY: 400 };

describe("lifeRandom", () => {
  // Why this test matters: seeds are often neighbours (the birds of a flock).
  // A hash that hardly mixes them makes a flock fly in step.
  it("spreads neighbouring seeds and salts evenly", () => {
    for (const draw of [
      (i: number) => lifeRandom(i),
      (i: number) => lifeRandom(5, i),
    ]) {
      const tenths = new Array<number>(10).fill(0);
      for (let i = 0; i < 5000; i += 1) tenths[Math.floor(draw(i) * 10)]! += 1;
      expect(Math.min(...tenths)).toBeGreaterThan(420);
      expect(Math.max(...tenths)).toBeLessThan(580);
    }
  });

  // Why this test matters: seeds cross to the page in 32-bit floats. One that
  // is rounded there makes another bird than the worker meant.
  it("has seeds that a 32-bit float holds exactly", () => {
    for (const id of [1, 987_654_321_012, -5]) {
      expect(seedOfId(id)).toBeLessThan(LIFE_SEEDS);
      expect(Math.fround(seedOfId(id))).toBe(seedOfId(id));
    }
  });
});

describe("gridPlaces", () => {
  // Why this test matters: the map is opened at another point each time. A
  // flock that depends on it would be elsewhere at the next visit.
  it("has the same places for the same ground, wherever the scene begins", () => {
    const one = enuFrameAt({ lat: -33.86, lng: 151.21 });
    const other = enuFrameAt(one.toLatLng({ x: 130, y: -90 }));
    const at = (frame: typeof one) =>
      new Map(
        gridPlaces(BOX, frame, 100).map(({ at: place, seed }) => [
          seed,
          one.toEnu(frame.toLatLng(place)),
        ]),
      );
    const [a, b] = [at(one), at(other)];
    const shared = [...a.keys()].filter((seed) => b.has(seed));
    expect(shared.length).toBeGreaterThan(30);
    for (const seed of shared) {
      expect(a.get(seed)!.x).toBeCloseTo(b.get(seed)!.x, 3);
      expect(a.get(seed)!.y).toBeCloseTo(b.get(seed)!.y, 3);
    }
  });

  // Why this test matters: a degree of longitude shrinks towards the poles. A
  // grid in plain degrees is dense there and would build for minutes.
  it("is as dense in the far north as at the equator", () => {
    for (const lat of [0, 45, 78]) {
      const places = gridPlaces(BOX, enuFrameAt({ lat, lng: 15 }), 100);
      expect(places.length).toBeGreaterThan(45);
      expect(places.length).toBeLessThan(85);
    }
  });
});
