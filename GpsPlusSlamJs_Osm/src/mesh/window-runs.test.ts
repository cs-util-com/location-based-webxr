import { describe, expect, it } from "vitest";

import { box, building, flats, frontsOf, street } from "./fronts-fixture.js";
import { GLAZING } from "./front-rules.js";
import { layoutFront } from "./window-layout.js";
import {
  BLOCK_VALUES,
  packWindows,
  PLACES_PER_M,
  RUN_LOOKS,
  RUN_PLACES,
  type CityWindows,
} from "./window-runs.js";

const town = [
  street(1, [
    [-200, -8],
    [200, -8],
  ]),
  ...Array.from({ length: 20 }, (_, i) =>
    building(500 + i, flats, box(i * 19 - 190, 0, 19, 13)),
  ),
  building(
    600,
    { building: "office", "building:levels": "50" },
    box(60, 40, 40, 40),
  ),
];
const fronts = frontsOf(town);

interface Read {
  readonly at: readonly [x: number, y: number, z: number];
  readonly across: readonly [x: number, z: number];
  readonly heightM: number;
  readonly looks: Uint8Array;
}
function read({ places, looks, blocks }: CityWindows): Read[] {
  const out: Read[] = [];
  for (let b = 0; b < blocks.length; b += BLOCK_VALUES) {
    const [x, y, z, , , , , first, count] = blocks.subarray(
      b,
      b + BLOCK_VALUES,
    );
    for (let i = first!; i < first! + count!; i++) {
      const p = [...places.subarray(i * RUN_PLACES, (i + 1) * RUN_PLACES)].map(
        (v) => v / PLACES_PER_M,
      );
      out.push({
        at: [x! + p[0]!, y! + p[1]!, z! + p[2]!],
        across: [p[3]!, p[4]!],
        heightM: p[5]!,
        looks: looks.subarray(i * RUN_LOOKS, (i + 1) * RUN_LOOKS),
      });
    }
  }
  return out;
}

describe("packWindows", () => {
  const packed = packWindows(fronts);
  const grids = read(packed);

  // Why this test matters: a grid lost or turned over in packing is a bare
  // wall, or windows that stand out from a corner into the street.
  it("keeps every grid, in front of its wall and along it", () => {
    const all = fronts.flatMap((front) =>
      layoutFront(front).runs.map((run) => ({ front, run })),
    );
    expect(grids).toHaveLength(all.length);
    for (const { front, run } of all) {
      const piece = front.pieces[run.piece]!;
      const share = (run.alongM - piece.startM) / piece.lengthM;
      const x =
        piece.a.x + (piece.b.x - piece.a.x) * share + front.normal.x * 0.03;
      const z = -(
        piece.a.y +
        (piece.b.y - piece.a.y) * share +
        front.normal.y * 0.03
      );
      const found = grids.find(
        ({ at, looks }) =>
          Math.hypot(at[0] - x, at[1] - run.lowM, at[2] - z) < 0.03 &&
          looks[0] === run.cols &&
          looks[1] === run.rows,
      );
      expect(found).toBeDefined();
      expect(found!.looks[5]! & 15).toBe(GLAZING[run.glazing]);
      // Its left edge to its right edge, turned right, looks out of the wall.
      const [dx, dz] = found!.across;
      expect(Math.hypot(dx, dz)).toBeCloseTo(run.cols * run.bayM, 1);
      expect(-dz * front.normal.x - dx * front.normal.y).toBeGreaterThan(0);
    }
  });

  // Why this test matters: a renderer leaves out a block by its sphere alone,
  // so a grid outside it would blink at the edge of the picture.
  it("gives each block a sphere around its grids", () => {
    const { blocks } = packed;
    for (let b = 0; b < blocks.length; b += BLOCK_VALUES) {
      const values = blocks.slice(b, b + BLOCK_VALUES);
      const [, , , x, y, z, radius] = values;
      const own = read({ ...packed, blocks: values });
      for (const { at, across, heightM } of own) {
        for (const [s, t] of [
          [0, 0],
          [1, 0],
          [0, 1],
          [1, 1],
        ] as const) {
          const d = Math.hypot(
            at[0] + across[0] * s - x!,
            at[1] + heightM * t - y!,
            at[2] + across[1] * s - z!,
          );
          expect(d).toBeLessThanOrEqual(radius! + 0.05);
        }
      }
    }
  });

  // Why this test matters: two visitors of one place, and one who comes back,
  // see the same street.
  it("gives the same bytes for the same city", () => {
    expect(packWindows(frontsOf(town))).toEqual(packed);
  });

  // Why this test matters: most places have some corner without buildings.
  it("is empty for no fronts", () => {
    expect(packWindows([]).blocks).toHaveLength(0);
  });
});
