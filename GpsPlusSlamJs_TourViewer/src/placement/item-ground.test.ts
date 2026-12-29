/**
 * Why these tests matter: the visitor's page cuts an item where its record
 * says the ground is. A height changed on the desktop that left the record
 * alone would cut the item in the air.
 */
import { describe, expect, it } from "vitest";

import { posedInGround, withGround } from "./item-ground.js";

const GEO = { lat: 47.5, lon: 8.7, alt: 400, headingDeg: 20 };

describe("an item in the ground", () => {
  it("leaves the ground where it is when only its height changes", () => {
    const item = { id: "a", geo: GEO, groundM: 0.3 };
    const up = posedInGround(item, { ...GEO, alt: 400.5 });
    expect(up.geo.alt).toBe(400.5);
    expect(up.groundM).toBeCloseTo(-0.2, 9);
    expect(posedInGround(up, GEO).groundM).toBeCloseTo(0.3, 9);
  });

  it("takes its depth along to another place", () => {
    const item = { id: "a", geo: GEO, groundM: 0.3 };
    const there = { ...GEO, lat: 47.6, alt: 420 };
    expect(posedInGround(item, there)).toEqual({ ...item, geo: there });
  });

  // Why: a record that gains an empty field differs from the file it came
  // from, and an untouched tour would read as changed.
  it("gives no ground to an item that is in none", () => {
    const item = { id: "a", geo: GEO };
    expect(posedInGround(item, { ...GEO, alt: 1 })).not.toHaveProperty(
      "groundM",
    );
    expect(withGround({ ...item, groundM: 1 }, null)).toEqual(item);
    expect(withGround(item, 0.2)).toEqual({ ...item, groundM: 0.2 });
  });
});
