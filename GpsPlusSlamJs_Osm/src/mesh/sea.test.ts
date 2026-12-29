/**
 * WHY THESE TESTS MATTER. The open sea has no area in the map, so it was drawn
 * as green land. The coast line says where it is; a mistake here floods a city
 * or dries a harbour, over the whole width of the picture.
 */

import { describe, expect, it } from "vitest";
import fc from "fast-check";

import type { LatLng, OsmFeature } from "../model/osm-feature.js";
import { containsPoint } from "../spatial/point-in-ring.js";
import { enuFrameAt, type EnuPoint } from "./enu.js";
import { coastOf, seaMask } from "./sea.js";

const FRAME = enuFrameAt({ lat: 44, lng: 9 });

let nextId = 1;
/** A coast way through ENU points, the land on its left. */
const coast = (...points: readonly (readonly [number, number])[]): OsmFeature =>
  way(points, { natural: "coastline" });
const way = (
  points: readonly (readonly [number, number])[],
  tags: Record<string, string>,
): OsmFeature => ({
  type: "way",
  id: nextId++,
  geometry: points.map(([x, y]): LatLng => FRAME.toLatLng({ x, y })),
  tags,
});

const AXIS = Array.from({ length: 21 }, (_, i) => i * 10 - 100);

/** The sea on a grid to 100 m, asked by ENU point. */
function seaOf(features: readonly OsmFeature[], axis = AXIS) {
  const sea = seaMask(coastOf(features, FRAME), axis, axis);
  return {
    size: sea?.reduce((sum, value) => sum + value, 0) ?? 0,
    at: (x: number, y: number) =>
      sea?.[axis.indexOf(y) * axis.length + axis.indexOf(x)] === 1,
  };
}

describe("seaMask", () => {
  it("lies on the right of the coast, in every direction it can run", () => {
    // Land in the north: the coast runs west to east... to the right is south.
    const north = seaOf([coast([-500, 5], [500, 5])]);
    expect(north.at(0, -50)).toBe(true);
    expect(north.at(0, 50)).toBe(false);
    const back = seaOf([coast([500, 5], [-500, 5])]);
    expect(back.at(0, -50)).toBe(false);
    expect(back.at(0, 50)).toBe(true);
    const east = seaOf([coast([5, -500], [5, 500])]);
    expect(east.at(50, 0)).toBe(true);
    expect(east.at(-50, 0)).toBe(false);
  });

  it("leaves an island dry, and a closed basin of the sea wet", () => {
    const ring = [
      [-45, -45],
      [45, -45],
      [45, 45],
      [-45, 45],
      [-45, -45],
    ] as const;
    const island = seaOf([coast(...ring)]);
    expect(island.at(0, 0)).toBe(false);
    expect(island.at(80, 0)).toBe(true);
    expect(island.at(0, 80)).toBe(true);
    const basin = seaOf([coast(...[...ring].reverse())]);
    expect(basin.at(0, 0)).toBe(true);
    expect(basin.at(0, 80)).toBe(false);
  });

  it("does not need the whole coast", () => {
    // THE LOADED MAP ENDS SOMEWHERE, and with it the line. What is mapped must
    // still decide the rows it passes.
    const cut = seaOf([coast([5, -500], [5, 45])]);
    expect(cut.at(50, 0)).toBe(true);
    expect(cut.at(-50, 0)).toBe(false);
  });

  it("lets the nearest coast decide where a piece is missing", () => {
    // A sound whose eastern shore is loaded only up to y = 0. Read row by row,
    // the sea ran on over the land behind it in a stripe to the picture's edge.
    const sound = seaOf([
      coast([-85, -500], [-85, 500]),
      coast([5, 0], [5, -500]),
    ]);
    expect(sound.at(-50, 40)).toBe(true);
    expect(sound.at(60, 40)).toBe(false);
    expect(sound.at(60, -40)).toBe(false);
  });

  it("knows open sea that no coast passes, by the nearest coast", () => {
    // A map cell far out has no coast of its own: its neighbour's tells.
    const off = seaOf([coast([-500, 300], [500, 300])]);
    expect(off.size).toBe(AXIS.length ** 2);
    expect(seaOf([coast([500, 300], [-500, 300])]).size).toBe(0);
  });

  it("paints nothing without a coast, at any height", () => {
    // A POLDER, A LAKE SHORE, AN AIRFIELD at 0 m: nothing there says "sea".
    expect(seaOf([]).size).toBe(0);
    const river = [
      [-500, 5],
      [500, 5],
    ] as const;
    expect(seaOf([way(river, { waterway: "river" })]).size).toBe(0);
  });

  it("reads a way that two map cells hold only once", () => {
    // Read twice, the strip between a line and itself is a second coast.
    const shore = coast([5, -500], [5, 500]);
    expect(coastOf([shore, shore], FRAME)).toHaveLength(1);
  });

  it("agrees with a point-in-polygon test for any island (property)", () => {
    fc.assert(
      fc.property(
        fc.array(fc.double({ min: 12, max: 95, noNaN: true }), {
          minLength: 3,
          maxLength: 24,
        }),
        (radii) => {
          // Counterclockwise around its middle: the land on the left.
          const ring = radii.map((r, i): EnuPoint => {
            const angle = (i / radii.length) * 2 * Math.PI;
            return { x: r * Math.cos(angle) + 0.37, y: r * Math.sin(angle) };
          });
          const points = [...ring, ring[0]!].map((p) => [p.x, p.y] as const);
          // OFF THE CORNERS' OWN LINES: there the last bit would decide.
          const axis = AXIS.map((v) => v + 0.123);
          const sea = seaOf([coast(...points)], axis);
          for (const x of axis) {
            for (const y of axis) {
              expect(sea.at(x, y)).toBe(!containsPoint(ring, { x, y }));
            }
          }
        },
      ),
      { numRuns: 60 },
    );
  });
});
