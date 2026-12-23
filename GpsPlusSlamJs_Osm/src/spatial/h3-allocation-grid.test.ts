import { gridDisk, latLngToCell } from "h3-js";
import { describe, expect, it } from "vitest";

import { flatFrameAt } from "../allocate/flat-frame.js";
import {
  circleShape,
  depthIn,
  groundDistance,
} from "../allocate/ground-shape.js";
import {
  type CheckedKind,
  REGION_FIELDS,
  type RegionSize,
} from "../allocate/rules.js";
import { flatFieldOf, spotIn } from "../allocate/spot.js";
import { FIELD_RES, createH3AllocationGrid } from "./h3-allocation-grid.js";

const grid = createH3AllocationGrid();
const SIZES: readonly RegionSize[] = ["small", "medium", "large"];

/** Places far apart in latitude, and one across 180 degrees. */
const FIELDS = [
  [0.3, 32.5],
  [50.1, 8.6],
  [69.6, 18.9],
  [-16.8, 180],
  [-54.8, -68.3],
].map(([lat, lng]) => latLngToCell(lat ?? 0, lng ?? 0, FIELD_RES));

const KIOSK: CheckedKind = {
  kind: "kiosk",
  groundRadiusM: 1,
  share: 1,
  promise: undefined,
  ratingColumn: "trade",
  minRating: 1,
  maxSlopePercent: undefined,
  bestGroundFirst: false,
};

describe("createH3AllocationGrid", () => {
  // Why this test matters: a promise counts inside its region, and a promise
  // of a small region has to look into the large one around it.
  it.each(FIELDS)("puts the regions of %s inside each other", (field) => {
    for (const [i, size] of SIZES.entries()) {
      const fields = grid.fieldsOf(grid.regionOf(field, size));
      expect(fields).toContain(field);
      expect(fields).toHaveLength(REGION_FIELDS[size]);
      for (const larger of SIZES.slice(i)) {
        const around = new Set(fields.map((f) => grid.regionOf(f, larger)));
        expect(around.size).toBe(1);
      }
    }
  });

  // Why this test matters: a small cell that is missing in the list would not
  // be looked at, and a ground could lie on water.
  it.each(FIELDS)("fills the field %s with small cells", (field) => {
    const flat = flatFieldOf(grid, field);
    const border = grid.borderOf(field).map(flat.frame.toEnu);
    let twice = 0;
    for (const [i, a] of border.entries()) {
      const b = border[(i + 1) % border.length] ?? a;
      twice += a.x * b.y - b.x * a.y;
    }
    const cells = (Math.abs(twice) / 2 / flat.cell.sideM ** 2).toFixed(0);
    expect(Number(cells)).toBe(343);
    expect(Math.abs(flat.cells.length - 343)).toBeLessThan(8);
  });

  // Why this test matters: a ground of a centimetre on the line between two
  // small cells lies on none of them. Nobody asked whether it is good ground
  // there, and it was placed with a rating of 0, also beside forbidden cells.
  it.each([0.001, 0.005, 0.009, 0.01])(
    "places no ground of %d m that lies on no small cell",
    (radiusM) => {
      const flat = flatFieldOf(grid, latLngToCell(69.6, 18.9, FIELD_RES));
      const { outline, sideM } = flat.cell;
      const inside = flat.cells.filter(
        ({ at }) => depthIn(flat.sides, at) >= flat.marginM,
      );
      const facts = { ratingOf: () => 1 };
      const ratings = new Set<number | undefined>();
      let onALine = 0;
      for (const which of inside.keys()) {
        for (const [i, a] of outline.entries()) {
          const b = outline[(i + 1) % outline.length] ?? a;
          // The middle of a side, as a first try. The next one is a middle.
          const [x, y] = [(a.x + b.x) / 2 / sideM, (a.y + b.y) / 2 / sideM];
          if (Math.max(Math.abs(x), Math.abs(y)) >= 0.5) continue;
          onALine++;
          const row = [(which + 0.5) / inside.length, x + 0.5, y + 0.5, 0];
          const kind = { ...KIOSK, groundRadiusM: radiusM };
          const next = () => row.shift() ?? 0.5;
          const spot = spotIn(flat, kind, facts, circleShape(radiusM), next);
          ratings.add(spot?.ratingHundredths);
        }
      }
      expect(onALine).toBeGreaterThan(500);
      expect(ratings).toEqual(new Set([100]));
    },
  );

  // Why this test matters: a neighbour that is left out is not asked for, and
  // two places could stand nearer than the rules allow.
  it.each(FIELDS)("finds every field near %s", (field) => {
    const frame = flatFrameAt(grid.middleOf(field));
    const ground = (id: string) => ({
      corners: grid.borderOf(id).map(frame.toEnu),
      roundM: 0,
    });
    const around = gridDisk(field, 9).filter((other) => other !== field);
    for (const metres of [0, 30, 150, 300, 600]) {
      const found = new Set(grid.fieldsWithin(field, metres));
      const near = around.filter(
        (other) => groundDistance(ground(field), ground(other)) <= metres,
      );
      expect(near.length).toBeGreaterThan(0);
      expect(near.filter((other) => !found.has(other))).toEqual([]);
      // Too many cost map data, so it may not be far too many either.
      expect(found.size).toBeLessThan(near.length * 2.2 + 13);
    }
  });
});
