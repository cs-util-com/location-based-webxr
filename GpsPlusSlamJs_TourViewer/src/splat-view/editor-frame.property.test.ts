import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { toEditorFrame } from "./editor-frame.js";

type Vec = readonly [number, number, number];

const namesOf = (own: number): string[] => [
  ...["x", "y", "z", "f_dc_0", "f_dc_1", "f_dc_2"],
  ...Array.from({ length: own * 3 }, (_, k) => `f_rest_${String(k)}`),
  ...["opacity", "scale_0", "scale_1", "scale_2"],
  ...["rot_0", "rot_1", "rot_2", "rot_3"],
];

function plyOf(names: string[], rows: number[][]): ArrayBuffer {
  const head = new TextEncoder().encode(
    [
      ...["ply", "format binary_little_endian 1.0"],
      `element vertex ${String(rows.length)}`,
      ...names.map((n) => `property float ${n}`),
      "end_header\n",
    ].join("\n"),
  );
  const out = new Uint8Array(head.length + rows.length * names.length * 4);
  out.set(head);
  out.set(new Uint8Array(Float32Array.from(rows.flat()).buffer), head.length);
  return out.buffer;
}

function rowsOf(names: string[], ply: ArrayBuffer): Map<string, number>[] {
  const all = new Float32Array(
    ply.slice(ply.byteLength % 4 === 0 ? 0 : ply.byteLength % 4),
  );
  const n = Number(
    /element vertex (\d+)/.exec(new TextDecoder("latin1").decode(ply))?.[1],
  );
  const values = all.slice(all.length - n * names.length);
  return Array.from(
    { length: n },
    (_, i) =>
      new Map(names.map((s, k) => [s, values[i * names.length + k] ?? NaN])),
  );
}

/** The colour functions in the file's order, without their constant factors:
 *  a turn mixes only what these say. */
const colourFunctions = ([x, y, z]: Vec): number[] => [
  ...[y, z, x],
  ...[x * y, y * z, 3 * z * z - 1, x * z, x * x - y * y],
  ...[y * (3 * x * x - y * y), x * y * z, y * (5 * z * z - 1)],
  ...[z * (5 * z * z - 3), x * (5 * z * z - 1)],
  ...[z * (x * x - y * y), x * (x * x - 3 * y * y)],
];

/** The three axes a turn (w, x, y, z) gives a splat. */
const axesOf = (v: Map<string, number>): number[] => {
  const [w = 0, x = 0, y = 0, z = 0] = [0, 1, 2, 3].map((k) =>
    v.get(`rot_${String(k)}`),
  );
  return [
    ...[1 - 2 * (y * y + z * z), 2 * (x * y + w * z), 2 * (x * z - w * y)],
    ...[2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x)],
    ...[2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y)],
  ];
};

const turned = ([x, y, z]: Vec): Vec => [-x, -y, z];
const near = (got: number[], want: number[]): void => {
  expect(got).toHaveLength(want.length);
  got.forEach((g, i) => expect(g).toBeCloseTo(want[i] ?? NaN, 4));
};

const unit = fc.double({ min: -1, max: 1, noNaN: true }).map(Math.fround);
const direction = fc
  .tuple(unit, unit, unit)
  .filter((v) => Math.hypot(...v) > 0.1)
  .map((v): Vec => {
    const l = Math.hypot(...v);
    return [v[0] / l, v[1] / l, v[2] / l];
  });
const turn = fc
  .tuple(unit, unit, unit, unit)
  .filter((q) => Math.hypot(...q) > 0.1)
  .map((q) => q.map((c) => c / Math.hypot(...q)));

const splat = (own: number) =>
  fc
    .tuple(
      fc.array(unit, { minLength: 6 + own * 3, maxLength: 6 + own * 3 }),
      fc.array(unit, { minLength: 4, maxLength: 4 }),
      turn,
    )
    .map((parts) => parts.flat());

describe("toEditorFrame", () => {
  // Why this test matters: a splat turned in its places but not in its axes or
  // its gloss looks right in no still picture of a test, only wrong from the
  // side in the editor. So all three are asked, from a random side.
  it("turns places, axes and colours together, and back", () => {
    fc.assert(
      fc.property(
        fc
          .constantFrom(0, 3, 8, 15)
          .chain((own) =>
            fc.tuple(
              fc.constant(own),
              fc.array(splat(own), { minLength: 1, maxLength: 5 }),
            ),
          ),
        direction,
        ([own, rows], side) => {
          const names = namesOf(own);
          const ply = plyOf(names, rows);
          const before = rowsOf(names, ply);
          const once = toEditorFrame(ply);
          const colour = (v: Map<string, number>, from: Vec): number[] =>
            [0, 1, 2].map((rgb) =>
              colourFunctions(from)
                .slice(0, own)
                .reduce(
                  (sum, f, k) =>
                    sum + f * (v.get(`f_rest_${String(rgb * own + k)}`) ?? NaN),
                  v.get(`f_dc_${String(rgb)}`) ?? NaN,
                ),
            );
          rowsOf(names, once).forEach((v, i) => {
            const was = before[i] ?? new Map<string, number>();
            const at = (m: Map<string, number>): Vec => [
              m.get("x") ?? NaN,
              m.get("y") ?? NaN,
              m.get("z") ?? NaN,
            ];
            near([...at(v)], [...turned(at(was))]);
            const axes = axesOf(was);
            near(
              axesOf(v),
              [0, 3, 6].flatMap((k) => [
                ...turned([
                  axes[k] ?? NaN,
                  axes[k + 1] ?? NaN,
                  axes[k + 2] ?? NaN,
                ]),
              ]),
            );
            near(colour(v, turned(side)), colour(was, side));
            for (const s of ["opacity", "scale_0", "scale_1", "scale_2"])
              expect(v.get(s)).toBe(was.get(s));
          });
          rowsOf(names, toEditorFrame(once)).forEach((v, i) => {
            const was = before[i];
            for (const s of names) {
              const sign = s.startsWith("rot_") ? -1 : 1;
              expect((v.get(s) ?? NaN) + 0).toBeCloseTo(
                sign * (was?.get(s) ?? NaN),
                12,
              );
            }
          });
        },
      ),
    );
  });

  // Why this test matters: the export says "failed" on a throw; a file with
  // nothing turned would go out as if it were fine.
  it("refuses what is no splat file", () => {
    expect(() => toEditorFrame(new ArrayBuffer(8))).toThrow("no PLY header");
  });
});
