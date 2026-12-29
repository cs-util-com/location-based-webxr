import { describe, expect, it } from "vitest";

import { lngDelta } from "./lng-delta.js";

describe("lngDelta", () => {
  // WHY THIS TEST MATTERS. Beside longitude 180 a plain difference is almost
  // 360 degrees: a cell next door would lie on the other side of the Earth.
  it("takes the shorter way round, and leaves an ordinary pair alone", () => {
    expect(lngDelta(-179.9, 180)).toBeCloseTo(0.1, 10);
    expect(lngDelta(179.9, -180)).toBeCloseTo(-0.1, 10);
    expect(lngDelta(179.9, -179.9)).toBeCloseTo(-0.2, 10);
    expect(lngDelta(7.25, 7)).toBeCloseTo(0.25, 10);
    expect(lngDelta(7, 7)).toBe(0);
  });
});
