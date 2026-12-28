/**
 * WHY THIS PROPERTY MATTERS. Each visit gets its map cells in another order. The
 * ground must end the same, to the last bit, or the same river lies elsewhere
 * on the next visit; and the stamp of a cell must say so, or it is built again
 * for nothing.
 */

import { cellToLatLng } from "h3-js";
import fc from "fast-check";
import { expect, it } from "vitest";
import type { HeightfieldData, OsmFeature } from "osm-h3";

import { fileOf, FRAME, HOME } from "./city-world-fixture.js";
import { ringFlower } from "./cell-order.js";
import { createGroundLevel, createGroundWater } from "./ground-level.js";
import { createHeldTerrain } from "./held-terrain.js";

const CELLS = ringFlower(HOME);

/** A grid to 2400 m, a post every 48 m, with humps of many heights. */
function humps(): HeightfieldData {
  const side = 101;
  const heights = Float32Array.from(
    { length: side * side },
    (_, i) => 10 + ((i * 7919) % 31),
  );
  return {
    heights,
    side,
    extentM: 2400,
    centreEnu: { x: 0, y: 0 },
    datum: 0,
    hasData: true,
    missing: 0,
    total: side * side,
    reliefM: 30,
    nearReliefM: 30,
  };
}

/** A lake that reaches from its cell into the next ones, and a bridge on it. */
function waterOf(cell: string, i: number): OsmFeature[] {
  const [lat, lng] = cellToLatLng(cell);
  const { x, y } = FRAME.toEnu({ lat, lng });
  const at = (points: readonly (readonly [number, number])[]) =>
    points.map(([dx, dy]) => FRAME.toLatLng({ x: x + dx, y: y + dy }));
  return [
    {
      type: "way",
      id: 2 * i + 1,
      tags: { natural: "water" },
      geometry: at([
        [-1500, -200],
        [900, -200],
        [900, 200],
        [-1500, 200],
        [-1500, -200],
      ]),
    },
    {
      type: "way",
      id: 2 * i + 2,
      tags: { highway: "residential", bridge: "yes" },
      geometry: at([
        [0, -190],
        [0, 190],
      ]),
    },
  ];
}

const FILES = new Map(
  CELLS.map((cell, i) => [
    cell,
    { ...fileOf(cell, []), features: waterOf(cell, i) },
  ]),
);

/** The ground after the cells came one by one, and the stamp of each cell. */
function endOf(order: readonly string[]) {
  const held: string[] = [];
  const frameOrigin = () => HOME;
  const terrain = createHeldTerrain(
    createGroundLevel({
      held: () => held,
      resultOf: (cell) => FILES.get(cell),
      frameOrigin,
    }),
  );
  terrain.hold(humps());
  const water = createGroundWater({
    terrain,
    frameOrigin,
    centre: () => HOME,
  });
  for (const cell of order) {
    held.push(cell);
    water.relevel();
  }
  return { grid: terrain.grid!, stamps: CELLS.map(water.stampOf) };
}

it("ends on the same ground and stamps in whatever order the cells come", () => {
  const usual = endOf(CELLS);
  expect(usual.stamps.some((stamp) => stamp !== 0)).toBe(true);
  fc.assert(
    fc.property(
      fc.shuffledSubarray(CELLS, { minLength: CELLS.length }),
      (order) => {
        const end = endOf(order);
        expect(end.grid.heights).toEqual(usual.grid.heights);
        expect(end.stamps).toEqual(usual.stamps);
      },
    ),
    { numRuns: 25 },
  );
});
