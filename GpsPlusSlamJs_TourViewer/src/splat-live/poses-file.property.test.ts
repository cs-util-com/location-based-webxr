import fc from "fast-check";
import { expect, it } from "vitest";

import { splatCamera } from "../splat-trainer/splat-inputs.js";
import { trainerCamera } from "./live-photos.js";
import { posesFile } from "./poses-file.js";

const between = (min: number, max: number) =>
  fc.double({ min, max, noNaN: true });
const triple = (x: fc.Arbitrary<number>) => fc.tuple(x, x, x);
const turn = fc
  .tuple(between(-1, 1), between(-1, 1), between(-1, 1), between(-1, 1))
  .filter((q) => Math.hypot(...q) > 0.1)
  .map(([x, y, z, w]): [number, number, number, number] => {
    const n = Math.hypot(x, y, z, w);
    return [x / n, y / n, z / n, w / n];
  });

// Why this test matters: other programs lay the photos over the splat by this
// file alone. The rounding must not move a point off the trainer's pixel for
// any walk, also one far from its origin, turned in any way.
it("puts any point on the pixel where the trainer has it", () => {
  fc.assert(
    fc.property(
      ...[triple(between(-2000, 2000)), turn, triple(between(-1, 1))],
      fc.record({
        ...{ fx: between(200, 2000), fy: between(200, 2000) },
        ...{ cx: between(100, 400), cy: between(100, 600) },
      }),
      (position, rotation, [x, y, z], lens) => {
        const camera = splatCamera(
          ...(["1", { position, rotation }, lens, 480, 640] as const),
        );
        const text = posesFile({
          photos: [{ entry: "1.jpg", train: true, camera }],
          ...{ folder: "", positions: "recorded" },
        });
        const { photos } = JSON.parse(text) as {
          photos: [{ worldToCamera: number[] } & typeof lens];
        };
        const [found] = photos;
        const { R, t, f, fy, cx, cy } = trainerCamera(camera, 480, 0);
        // A point 2 to 4 m in front of the camera, given in its own view.
        const own = [x, y, 3 + z];
        const world = [0, 1, 2].map((a) =>
          [0, 1, 2].reduce(
            (sum, r) =>
              sum + (R[r * 3 + a] ?? NaN) * ((own[r] ?? NaN) - (t[r] ?? NaN)),
            0,
          ),
        );
        const m = found.worldToCamera;
        const seen = [0, 1, 2].map((r) =>
          [...world, 1].reduce(
            (sum, v, c) => sum + (m[r * 4 + c] ?? NaN) * v,
            0,
          ),
        );
        const [sx = NaN, sy = NaN, sz = NaN] = seen;
        expect((sx / sz) * found.fx + found.cx).toBeCloseTo(
          (x / (3 + z)) * f + cx,
          1,
        );
        expect((sy / sz) * found.fy + found.cy).toBeCloseTo(
          (y / (3 + z)) * fy + cy,
          1,
        );
      },
    ),
  );
});
