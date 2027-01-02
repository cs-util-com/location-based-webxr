import { describe, expect, it } from "vitest";

import { VEHICLE_KINDS, VEHICLE_SIZE_M } from "../mesh/vehicle-kinds.js";
import { CORNER_FIELDS, PAINT, vehicleTable } from "./vehicle-models.js";

const tables = { near: vehicleTable(false), far: vehicleTable(true) };

/** The corners of a kind, without those that only fill up its row. */
function cornersOf(
  { values, corners, triangles }: ReturnType<typeof vehicleTable>,
  kind: number,
) {
  return Array.from({ length: triangles[kind]! * 3 }, (_, i) => {
    const at = (kind * corners + i) * CORNER_FIELDS;
    const [x, y, z, paint] = values.subarray(at, at + 4) as unknown as number[];
    return { x: x!, y: y!, z: z!, paint: paint! };
  });
}

describe("vehicleTable", () => {
  // Why this test matters: the traffic keeps its distance by the sizes of the
  // list. A model that is longer sticks in the car before it, and one whose
  // wheels are not at 0 floats or sinks.
  it("has models of the size the traffic reckons with, on their wheels", () => {
    for (const table of Object.values(tables)) {
      VEHICLE_KINDS.forEach((kind, i) => {
        const [length, width, height] = VEHICLE_SIZE_M[kind];
        const all = cornersOf(table, i).filter(({ paint }) => paint > -9);
        const span = (axis: "x" | "y" | "z") => {
          const values = all.map((c) => c[axis]);
          return [Math.min(...values), Math.max(...values)] as const;
        };
        const [[back, front], [foot, top]] = [span("z"), span("y")];
        expect(front - back).toBeGreaterThan(length * 0.9);
        expect(front - back).toBeLessThan(length * 1.07);
        expect(Math.abs(foot)).toBeLessThan(0.02);
        expect(top).toBeGreaterThan(height * 0.94);
        expect(top).toBeLessThan(height * 1.08);
        // Mirrors may stick out a hand's breadth on each side.
        expect(span("x")[1] - span("x")[0]).toBeLessThan(width + 0.45);
      });
    }
  });

  // Why this test matters: it holds the draws to what a phone can do. A street
  // has up to sixty near and four hundred far vehicles.
  it("keeps to its triangles", () => {
    VEHICLE_KINDS.forEach((kind, i) => {
      // A bus is a row of windows, and there are few of them.
      expect(tables.near.triangles[i]).toBeLessThan(kind === "bus" ? 520 : 400);
      expect(tables.far.triangles[i]).toBeLessThan(140);
    });
  });

  // Why this test matters: at night the lamps are what is seen of a car, white
  // before it and red behind it.
  it("has lamps, white ahead and red behind", () => {
    for (const table of Object.values(tables)) {
      VEHICLE_KINDS.forEach((kind, i) => {
        if (kind === "bicycle" && table === tables.far) return;
        const at = (paint: number) =>
          cornersOf(table, i)
            .filter((c) => c.paint === paint)
            .map(({ z }) => z);
        expect(Math.max(...at(PAINT.head))).toBeLessThan(0);
        expect(Math.min(...at(PAINT.tail))).toBeGreaterThan(0);
      });
    }
  });

  // Why this test matters: one odd number makes a whole instance vanish.
  it("has finite numbers and no more corners than it says", () => {
    for (const { values, corners } of Object.values(tables)) {
      expect(values.every(Number.isFinite)).toBe(true);
      expect(values).toHaveLength(
        VEHICLE_KINDS.length * corners * CORNER_FIELDS,
      );
    }
  });
});
