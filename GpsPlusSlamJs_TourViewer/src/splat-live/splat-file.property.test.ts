import fc from "fast-check";
import { expect, it } from "vitest";

import { splatFile } from "./splat-file.js";
import { ROW } from "./start-discs.js";

/** Each vertex of a PLY file by the names in its header. */
async function vertices(ply: Blob): Promise<Map<string, number>[]> {
  const bytes = await ply.arrayBuffer();
  const text = new TextDecoder("latin1").decode(bytes);
  const from = text.indexOf("end_header\n") + "end_header\n".length;
  const names = [...text.slice(0, from).matchAll(/property float (\S+)/g)].map(
    (m) => m[1] ?? "",
  );
  const values = new Float32Array(bytes.slice(from));
  return Array.from(
    { length: values.length / names.length },
    (_, i) =>
      new Map(names.map((n, k) => [n, values[i * names.length + k] ?? NaN])),
  );
}

// Why this test matters: the splats left out are closed up in two arrays, the
// values and the colour terms. One step apart, every splat after the first gap
// shows the view-dependent colour of another, which no score tells.
it("gives every splat left in the file its own values", async () => {
  /** Why a splat is left out, or that it stays. */
  const kind = fc.constantFrom("stays", "invisible", "far");
  await fc.assert(
    fc.asyncProperty(
      fc.array(kind, { minLength: 1, maxLength: 40 }),
      fc.constantFrom(0, 3, 8, 15),
      fc.boolean(),
      async (kinds, shK, cut) => {
        const n = kinds.length;
        const data = new Float32Array(n * ROW);
        const sh = new Float32Array(n * shK * 3);
        kinds.forEach((k, i) => {
          // Every value tells whose it is; the place too, within a metre.
          const x = (k === "far" ? 50 : 0) + i / 64;
          data.set([x, i, -2 - i / 64, -3 - i / 64, -3, -4], i * ROW);
          data[i * ROW + 1] = i / 128;
          data.set([1, 0, 0, 0, i / 32, -i / 32, 0], i * ROW + 6);
          data[i * ROW + 13] = k === "invisible" ? -20 : 2;
          for (let c = 0; c < shK * 3; c++) sh[i * shK * 3 + c] = i + c / 64;
        });
        const { ply, splats } = splatFile(
          { data, n, sh: shK === 0 ? null : sh, shK },
          {
            ...{ f: 200, cameras: [[0, 0, 0]], dilate: 0.1 },
            ...{ keepM: cut ? 10 : null, trained: [[0, 0, 0]] },
          },
        );
        const left = kinds.flatMap((k, i) =>
          k === "stays" || (k === "far" && !cut) ? [i] : [],
        );
        const got = await vertices(ply);
        expect(splats).toBe(left.length);
        expect(got).toHaveLength(left.length);
        left.forEach((i, at) => {
          const v = got[at];
          expect(v?.get("y")).toBe(i / 128);
          expect(v?.get("z")).toBe(-2 - i / 64);
          expect(v?.get("scale_0")).toBe(-3 - i / 64);
          const share = 1 / (1 + Math.exp(-i / 32));
          expect(v?.get("f_dc_0")).toBeCloseTo(
            (share - 0.5) / 0.28209479177387814,
            5,
          );
          for (let c = 0; c < shK * 3; c++) {
            expect(v?.get(`f_rest_${String(c)}`)).toBe(i + c / 64);
          }
        });
      },
    ),
  );
});
