import { expect, it } from "vitest";

import { FLOOR, landing, surfaceAt, TOPS } from "./surfaces.js";

const down = { x: 0, y: -1, z: 0 };

it("lands on the top below a figure, and on the floor beside it", () => {
  // Why this test matters: a figure dragged over the table must sit on it.
  for (const top of TOPS) {
    expect(landing({ x: top.x, y: 2, z: top.z }, down)).toEqual({ x: top.x, y: top.y, z: top.z });
    expect(surfaceAt(top.x, top.z)).toBe(top.y);
  }
  expect(landing({ x: -0.8, y: 2, z: 0.9 }, down)).toEqual({ x: -0.8, y: 0, z: 0.9 });
});

it("counts the side of the furniture as its top and keeps the feet off the edge", () => {
  // Why this test matters: from the front a finger meets the table's side
  // first; the figure must not end up under it or half over its edge.
  const table = TOPS[0];
  const spot = landing({ x: 0, y: 1, z: 2 }, { x: 0, y: -0.33, z: -1 });
  expect(spot.y).toBe(table.y);
  expect(spot.z).toBeLessThan(table.z + table.d / 2);
  expect(surfaceAt(spot.x, spot.z)).toBe(table.y);
});

it("keeps the figure in the room and says when a ray never comes down", () => {
  // Why this test matters: a drag towards the wall must not lose the figure.
  expect(landing({ x: 0, y: 1, z: 2 }, { x: 0, y: 0.2, z: -1 })).toBe(null);
  expect(landing({ x: 0, y: 1, z: 0 }, { x: 50, y: -1, z: 0 }).x).toBeLessThan(FLOOR.x);
});
