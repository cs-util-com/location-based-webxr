import { describe, expect, it } from "vitest";

import { centred, lampRoom, SIZES } from "./sizes";

// Why these tests matter: the sentences of the scene say at which cube size the
// pole of the lamp vanishes and that finer cubes cost more. They are written by
// hand, so the cubes have to keep agreeing with them.

describe("lampRoom", () => {
  const rooms = SIZES.map((_, level) => lampRoom(level));

  it("loses the pole at the two coarse sizes only", () => {
    expect(rooms.map((room) => room.hasPole)).toEqual([
      false,
      false,
      true,
      true,
      true,
    ]);
  });

  it("needs more cubes with every finer size, and fits the bar", () => {
    const totals = rooms.map((room) => room.total);
    expect(totals).toEqual([...totals].sort((a, b) => a - b));
    expect(new Set(totals).size).toBe(totals.length);
    expect(totals.at(-1)).toBeLessThanOrEqual(14200);
    expect(totals.at(-1)).toBeGreaterThan(13000);
  });
});

describe("centred", () => {
  it.each(SIZES)("puts a cube of %s m around the pole", (cell) => {
    const middle = (1.23 - centred(1.23, cell) - cell / 2) / cell;
    expect(middle).toBeCloseTo(Math.round(middle));
  });
});
