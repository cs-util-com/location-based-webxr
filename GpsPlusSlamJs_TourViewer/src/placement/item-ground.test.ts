/**
 * Why these tests matter: the visitor's page cuts an item where its record
 * says the ground is. A height changed on the desktop that left the record
 * alone would cut the item in the air.
 */
import { describe, expect, it } from "vitest";

import type { TourStation } from "gps-plus-slam-app-framework/ar/tour-manifest";

import {
  itemScale,
  onItsGround,
  posedInGround,
  resizedInGround,
  withGround,
} from "./item-ground.js";

const GEO = { lat: 47.5, lon: 8.7, alt: 400, headingDeg: 20 };

// Why: a depth is written in the item's own metres, and heights are the
// world's. Taken for each other they cut an item in a resized folder at the
// wrong height.
it("tells how much larger the folders of an item draw it", () => {
  const pose = { position: [0, 0, 0], rotation: [0, 0, 0, 1] };
  const pin = (id: string) => ({ id, kind: "shortText", caption: id, pose });
  const inner = { id: "f", kind: "folder", scale: 3, children: [pin("in")] };
  const outer = { id: "g", kind: "folder", scale: 2, children: [inner] };
  const stations = [
    { id: "s", geo: GEO, children: [pin("out"), outer] },
  ] as unknown as TourStation[];
  expect(itemScale(stations, { id: "in", station: "s" })).toBe(6);
  expect(itemScale(stations, { id: "out", station: "s" })).toBe(1);
  expect(itemScale(stations, { id: "in", station: "none" })).toBe(1);
  expect(itemScale(stations, { id: "in" })).toBe(1);
});

describe("an item in the ground", () => {
  it("leaves the ground where it is when it is raised, at any folder's scale", () => {
    const item = { id: "a", geo: GEO, groundM: 0.3 };
    const up = posedInGround(item, { ...GEO, alt: 400.5 }, 1);
    expect(up.geo.alt).toBe(400.5);
    expect(up.groundM).toBeCloseTo(-0.2, 9);
    // Half a metre of the world is 25 cm of an item drawn twice as large.
    const large = posedInGround(item, { ...GEO, alt: 400.5 }, 2);
    expect(large.groundM).toBeCloseTo(0.05, 9);
  });

  // Why: what lies on the ground is cut away whole by a ground over its pose.
  it("comes out onto the ground for a view that lies on it", () => {
    const item = { id: "a", geo: GEO, groundM: 0.3 };
    expect(onItsGround(item, 2)).toEqual({
      id: "a",
      geo: { ...GEO, alt: 400.6 },
    });
    // One whose pose is over the ground keeps its height.
    expect(onItsGround({ ...item, groundM: -0.4 }, 2)).toEqual({
      ...{ id: "a", geo: GEO },
    });
    const whole = { id: "a", geo: GEO };
    expect(onItsGround(whole, 2)).toBe(whole);
  });

  // Why: a height from GPS is metres off, and is put right on the desktop,
  // which draws the item whole. A ground left where it was would lie over all
  // of it: every visitor would miss the item, and its author see nothing wrong.
  it("goes down with it when it is lowered", () => {
    const item = { id: "a", geo: GEO, groundM: 0.1 };
    for (const alt of [399.5, 397, -200]) {
      expect(posedInGround(item, { ...GEO, alt }, 1)).toEqual({
        ...item,
        geo: { ...GEO, alt },
      });
    }
  });

  // Why: the format refuses a whole tour for a ground farther off than that,
  // and a typing error is enough to get there.
  it("is in none where it was raised out of the format's range", () => {
    const item = { id: "a", geo: GEO, groundM: 0.3 };
    const at = (alt: number) => posedInGround(item, { ...GEO, alt }, 1);
    expect(at(900).groundM).toBeCloseTo(-499.7, 6);
    expect(at(901)).not.toHaveProperty("groundM");
  });

  // Why: an item shrinks towards its pose. A ground over that would lie over
  // the whole item once it is small enough, for visitors only.
  it("shows no less of itself when it is made smaller, and more when larger", () => {
    const item = { id: "a", geo: GEO, groundM: 0.4 };
    expect(resizedInGround(item, 0.7).groundM).toBeCloseTo(0.28, 9);
    expect(resizedInGround(item, 2)).toBe(item);
    const low = { ...item, groundM: -0.2 };
    expect(resizedInGround(low, 0.5)).toBe(low);
  });

  // Why: the 3D view reads a pose back through its station's frame, which is
  // off by rounding. Read as another place, a lifted item keeps its cut and
  // hangs in the air without its lower part.
  it("counts a place off by rounding as the same", () => {
    const item = { id: "a", geo: GEO, groundM: 0.3 };
    const at = (offDeg: number) =>
      posedInGround(
        item,
        { ...GEO, lat: GEO.lat + offDeg, lon: GEO.lon - offDeg, alt: 400.5 },
        1,
      ).groundM;
    // A micrometre, and a centimetre.
    expect(at(1e-11)).toBeCloseTo(-0.2, 9);
    expect(at(1e-7)).toBe(0.3);
  });

  it("takes its depth along to another place", () => {
    const item = { id: "a", geo: GEO, groundM: 0.3 };
    const there = { ...GEO, lat: 47.6, alt: 420 };
    expect(posedInGround(item, there, 1)).toEqual({ ...item, geo: there });
  });

  // Why: a record that gains an empty field differs from the file it came
  // from, and an untouched tour would read as changed.
  it("gives no ground to an item that is in none", () => {
    const item = { id: "a", geo: GEO };
    expect(posedInGround(item, { ...GEO, alt: 900 }, 1)).not.toHaveProperty(
      "groundM",
    );
    expect(withGround({ ...item, groundM: 1 }, null)).toEqual(item);
    expect(withGround(item, 0.2)).toEqual({ ...item, groundM: 0.2 });
  });
});
