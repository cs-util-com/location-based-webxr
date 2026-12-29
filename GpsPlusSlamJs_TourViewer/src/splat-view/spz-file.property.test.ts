import createSpzModule from "@adobe/spz";
import { SplatFileType, transcodeSpz } from "@sparkjsdev/spark";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { gaussiansToPly } from "../splat-live/splat-js/ply.js";
import { plyToSpz } from "./spz-file.js";

const C0 = 0.28209479177387814;
const share = (logit: number): number => 1 / (1 + Math.exp(-logit));
const near = (range: number) =>
  fc.double({ min: -range, max: range, noNaN: true });

const splat = fc.record({
  place: fc.tuple(near(2000), near(50), near(2000)),
  size: fc.tuple(
    ...[0, 1, 2].map(() => fc.double({ min: -9, max: 3, noNaN: true })),
  ),
  turn: fc
    .tuple(near(1), near(1), near(1), near(1))
    .filter((q) => Math.hypot(...q) > 0.1),
  colour: fc.tuple(near(4), near(4), near(4)),
  opacity: near(5),
});
type Splat = typeof splat extends fc.Arbitrary<infer T> ? T : never;

/** What the trainer holds of `splats`, as its own PLY; colour number `c` of
 *  splat `i` is `restOf(i, c)`. */
async function plyOf(
  splats: readonly Splat[],
  shK: number,
  restOf: (i: number, c: number) => number,
): Promise<ArrayBuffer> {
  const n = splats.length;
  const data = new Float32Array(n * 16);
  const sh = Float32Array.from({ length: n * shK * 3 }, (_, k) =>
    restOf(Math.floor(k / (shK * 3)), k % (shK * 3)),
  );
  splats.forEach((s, i) =>
    data.set(
      [...s.place, ...s.size, ...s.turn, ...s.colour, s.opacity],
      i * 16,
    ),
  );
  return gaussiansToPly(data, n, shK === 0 ? null : sh, shK).arrayBuffer();
}

async function read(spz: Uint8Array) {
  const library = await createSpzModule();
  const to = library.CoordinateSystem.UNSPECIFIED;
  return library.loadSpzFromBuffer(spz, { to });
}

const unit = (q: readonly number[]): number[] => {
  const l = Math.hypot(...q);
  return q.map((x) => x / l);
};
/** 1 for the same turn, whichever of its two signs it is written with. */
const sameTurn = (a: readonly number[], b: readonly number[]): number =>
  Math.abs(unit(a).reduce((sum, x, k) => sum + x * (unit(b)[k] ?? NaN), 0));

describe("a splat file as an SPZ", () => {
  // Why this test matters: the zip holds this file in place of the PLY, so
  // whatever it changes is lost for good. A column taken for another one, or
  // the three colours in the wrong order, still gives a file that opens.
  it("keeps every splat's values within the format's steps", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(splat, { minLength: 1, maxLength: 30 }),
        fc.constantFrom(0, 1, 2, 3),
        async (splats, degree) => {
          const shK = [0, 3, 8, 15][degree] ?? 0;
          const restOf = (i: number, c: number): number =>
            (((i * 7 + c * 5) % 29) - 14) / 16;
          const got = await read(
            await plyToSpz(await plyOf(splats, shK, restOf)),
          );
          expect(got.numPoints).toBe(splats.length);
          expect(got.shDegree).toBe(degree);
          splats.forEach((s, i) => {
            for (let a = 0; a < 3; a++) {
              const at = i * 3 + a;
              const off = (got.positions[at] ?? NaN) - (s.place[a] ?? NaN);
              expect(Math.abs(off)).toBeLessThan(0.0003);
              const size = (got.scales[at] ?? NaN) - (s.size[a] ?? NaN);
              expect(Math.abs(size)).toBeLessThanOrEqual(0.0315);
              const dc = (share(s.colour[a] ?? NaN) - 0.5) / C0;
              const colour = (got.colors[at] ?? NaN) - dc;
              expect(Math.abs(colour)).toBeLessThan(0.0135);
              for (let k = 0; k < shK; k++) {
                const rest = got.sh[(i * shK + k) * 3 + a] ?? NaN;
                expect(
                  Math.abs(rest - restOf(i, a * shK + k)),
                ).toBeLessThanOrEqual(0.0315);
              }
            }
            const opacity = share(got.alphas[i] ?? NaN) - share(s.opacity);
            expect(Math.abs(opacity)).toBeLessThan(0.0021);
            const [w = 0, x = 0, y = 0, z = 0] = s.turn;
            expect(
              sameTurn(
                [...got.rotations.slice(i * 4, i * 4 + 4)],
                [x, y, z, w],
              ),
            ).toBeGreaterThan(0.99999);
          });
        },
      ),
      { numRuns: 60 },
    );
  });

  // Why this test matters: a viewer and most editors read the file with other
  // code than the library that wrote it. A frame or a turn that the two take
  // differently would stand the place on its head, or mirror it.
  it("stands in Spark as the PLY does: same way up, same way round", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(splat, { minLength: 1, maxLength: 20 }),
        async (splats) => {
          const ply = await plyOf(splats, 3, () => 0.25);
          const spz = await plyToSpz(ply);
          /** What Spark reads in the file; it says it only as an SPZ. */
          const seen = async (fileBytes: Uint8Array, fileType: SplatFileType) =>
            read(
              (await transcodeSpz({ inputs: [{ fileBytes, fileType }] }))
                .fileBytes as Uint8Array,
            );
          const a = await seen(new Uint8Array(ply), SplatFileType.PLY);
          const b = await seen(spz, SplatFileType.SPZ);
          expect(b.numPoints).toBe(splats.length);
          expect(a.numPoints).toBe(splats.length);
          splats.forEach((s, i) => {
            for (let k = i * 3; k < i * 3 + 3; k++) {
              const places = [a.positions[k] ?? NaN, b.positions[k] ?? NaN];
              expect(
                Math.abs((places[0] ?? NaN) - (places[1] ?? NaN)),
              ).toBeLessThan(0.0006);
              // And not both turned.
              expect(
                Math.abs((places[1] ?? NaN) - (s.place[k - i * 3] ?? NaN)),
              ).toBeLessThan(0.0006);
            }
            const turn = (c: typeof a) => [
              ...c.rotations.slice(i * 4, i * 4 + 4),
            ];
            expect(sameTurn(turn(a), turn(b))).toBeGreaterThan(0.9999);
          });
        },
      ),
      { numRuns: 30 },
    );
  });

  // Why this test matters: whoever saves must get the PLY where the small
  // file would be wrong. One that is missing splats, or has one in another
  // place, opens without a word.
  it("refuses what it cannot keep, and what does not read back whole", async () => {
    const at = (x: number): Splat => ({
      ...{ place: [x, 0, 0], size: [-3, -3, -3], turn: [1, 0, 0, 0] },
      ...{ colour: [0, 0, 0], opacity: 1 },
    });
    const none = (): number => 0;
    for (const x of [5000, -5000, NaN])
      await expect(plyToSpz(await plyOf([at(x)], 0, none))).rejects.toThrow(
        /too far away/,
      );
    await expect(plyToSpz(new ArrayBuffer(8))).rejects.toThrow(/no PLY header/);
    const real = await createSpzModule();
    const short = (): Promise<typeof real> =>
      Promise.resolve({
        ...{ CoordinateSystem: real.CoordinateSystem },
        saveSpzToBuffer: () => new Uint8Array(3),
        loadSpzFromBuffer: () => ({ numPoints: 1 }),
      } as unknown as typeof real);
    await expect(
      plyToSpz(await plyOf([at(0), at(1)], 0, none), short),
    ).rejects.toThrow(/1 splats in place of 2/);
  });
});
