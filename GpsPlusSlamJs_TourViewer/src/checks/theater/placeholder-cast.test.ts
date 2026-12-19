import { describe, expect, it } from "vitest";
import { CARD_WIDTH_M, placeOf, tonesOf } from "./placeholder-cast";

describe("where the characters stand", () => {
  // Why this test matters: three.js draws nothing of a card outside the
  // picture. Characters beside an upright phone's view would cost nothing,
  // and "five work" would be said of three.
  it("keeps all of them in an upright phone's picture", () => {
    const halfPictureDeg = 20;
    const edges = tonesOf(5).map((_, i) => {
      const { x, z } = placeOf(i);
      const toEdge = Math.atan(CARD_WIDTH_M / 2 / Math.hypot(x, z));
      return ((Math.abs(Math.atan2(x, -z)) + toEdge) * 180) / Math.PI;
    });
    expect(edges).toHaveLength(5);
    expect(Math.max(...edges)).toBeLessThan(halfPictureDeg);
  });
});
