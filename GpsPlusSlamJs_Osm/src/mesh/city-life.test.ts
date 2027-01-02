import { describe, expect, it } from "vitest";

import { BOX, FRAME, rectOf, wayOf } from "../test-utils/enu-features.js";
import { buildCityLife, lifeBuffers } from "./city-life.js";

describe("buildCityLife", () => {
  const life = () =>
    buildCityLife(
      [
        rectOf(1, { natural: "water" }, [900, 90]),
        wayOf(2, { waterway: "canal" }, [
          [-400, 0],
          [400, 0],
        ]),
      ],
      { frame: FRAME, box: BOX, climate: "temperate", roadLiftM: 0 },
    );

  // Why this test matters: a buffer that is missing here is copied to the page
  // without a word, which costs a phone the time the list is there to save.
  it("names every buffer it holds, each once", () => {
    const built = life();
    const held: unknown[] = [];
    const collect = (value: unknown): void => {
      if (ArrayBuffer.isView(value)) held.push(value.buffer);
      else if (typeof value === "object" && value !== null)
        Object.values(value).forEach(collect);
    };
    collect(built);
    const named = lifeBuffers(built);
    expect(new Set(named)).toEqual(new Set(held));
    expect(new Set(named).size).toBe(named.length);
  });

  // Why this test matters: one number that is none makes a whole draw vanish
  // on some phones.
  it("holds finite numbers, and the same ones twice", () => {
    const built = life();
    for (const buffer of lifeBuffers(built)) {
      const numbers = new Float32Array(buffer as ArrayBuffer);
      expect(numbers.length).toBeGreaterThanOrEqual(0);
      expect(numbers.every(Number.isFinite)).toBe(true);
    }
    expect(life()).toEqual(built);
  });
});
