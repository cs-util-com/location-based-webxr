import fc from "fast-check";
import { expect, it } from "vitest";

import { splatFile, splatValues } from "./splat-file.js";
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

// Why this test matters: a run goes on from its file. The opacities there are
// not the trainer's; taken as they are, thin splats would be corrected twice
// and grow into needles. Every other number must come back as it was.
it("gives the trainer back what it wrote", async () => {
  const number = (min: number, max: number) =>
    fc.double({ min, max, noNaN: true });
  const row = fc.record({
    place: fc.tuple(number(-9, 9), number(-9, 9), number(-60, -1)),
    size: fc.tuple(number(-6, 0), number(-6, 0), number(-6, 0)),
    colour: fc.tuple(number(-6, 6), number(-6, 6), number(-6, 6)),
    opacity: number(-3, 5),
  });
  await fc.assert(
    fc.asyncProperty(
      fc.array(row, { minLength: 1, maxLength: 20 }),
      fc.constantFrom(0, 45),
      async (rows, perSplat) => {
        const n = rows.length;
        const data = new Float32Array(n * ROW);
        rows.forEach((r, i) =>
          data.set(
            [...r.place, ...r.size, 0.5, 0.5, 0.5, 0.5, ...r.colour, r.opacity],
            i * ROW,
          ),
        );
        const sh = Float32Array.from({ length: n * perSplat }, (_, k) => k / 8);
        const frame = { f: 300, cameras: [[0, 0, 0] as const], dilate: 0.1 };
        const { ply, splats } = splatFile(
          {
            ...{ data: data.slice(), n, shK: perSplat / 3 },
            sh: perSplat === 0 ? null : sh.slice(),
          },
          { ...frame, keepM: null, trained: [] },
        );
        // A splat too small to be seen is not in the file; none here is.
        fc.pre(splats === n);
        const back = splatValues(await ply.arrayBuffer(), frame);
        expect(back).toMatchObject({ n, shK: perSplat / 3 });
        expect(back.sh ?? new Float32Array()).toEqual(sh);
        data.forEach((v, k) => expect(back.data[k]).toBeCloseTo(v, 2));
      },
    ),
  );
});

// Why this test matters: one number that is none spreads over the whole
// picture within a few steps of training.
it("leaves out a splat with a broken number, and takes no file without any", async () => {
  const data = new Float32Array(2 * ROW);
  data.set([0, 0, -2, -3, -3, -3, 1, 0, 0, 0, 0, 0, 0, 2], 0);
  data.set([1, 0, -2, -3, -3, -3, 1, 0, 0, 0, NaN, 0, 0, 2], ROW);
  const frame = { f: 300, cameras: [[0, 0, 0] as const], dilate: 0.1 };
  const fileOf = (from: number, n: number) =>
    splatFile(
      { ...{ data: data.slice(from * ROW), n, sh: null }, shK: 0 },
      { ...frame, keepM: null, trained: [] },
    ).ply.arrayBuffer();
  expect(splatValues(await fileOf(0, 2), frame).n).toBe(1);
  const broken = await fileOf(1, 1);
  expect(() => splatValues(broken, frame)).toThrow(/no splat/);
});
