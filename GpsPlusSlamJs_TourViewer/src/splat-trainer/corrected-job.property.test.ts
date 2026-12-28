import fc from "fast-check";
import {
  composePose,
  invertPose,
} from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import type { DepthSample } from "gps-plus-slam-app-framework/state";
import { expect, it } from "vitest";

import { correctedJob } from "./corrected-job.js";
import {
  splatCamera,
  type CameraPose,
  type WindowJob,
} from "./splat-inputs.js";

const metre = fc.double({ min: -20, max: 20, noNaN: true });
const part = fc.double({ min: -1, max: 1, noNaN: true });
const pose: fc.Arbitrary<CameraPose> = fc
  .record({
    position: fc.tuple(metre, metre, metre),
    q: fc.tuple(part, part, part, part).filter((q) => Math.hypot(...q) > 0.1),
  })
  .map(({ position, q: [x, y, z, w] }) => {
    const n = Math.hypot(x, y, z, w);
    return { position, rotation: [x / n, y / n, z / n, w / n] };
  });
const copy = (p: CameraPose) => ({
  position: p.position,
  rotation: p.rotation,
});

// Why: a depth reading that does not follow its photo starts the splat in the
// wrong place, whatever way the photo was moved.
it("keeps every depth reading where it was as seen from its photo", () => {
  fc.assert(
    fc.property(pose, pose, pose, (from, to, taken) => {
      const K = { fx: 40, fy: 40, cx: 32, cy: 24 };
      const sample = {
        cameraPos: taken.position,
        cameraRot: taken.rotation,
        points: [],
      } as unknown as DepthSample;
      const job = {
        photos: [
          {
            name: "a.jpg",
            entry: "a.jpg",
            train: true,
            camera: splatCamera("a.jpg", from, K, 64, 48),
            pose: from,
            depth: [sample],
            shell: false,
          },
        ],
      } as unknown as WindowJob;
      const r = correctedJob(
        job,
        {
          used: true,
          photos: [{ index: 0, ...copy(to), heldOut: false, carried: false }],
          lens: { ...K, k: 0, k2: 0 },
        } as unknown as Parameters<typeof correctedJob>[1],
        { width: 64, height: 48 },
      );
      if (r.kind !== "corrected") throw new Error(r.why);
      const photo = r.job.photos[0];
      const moved = photo?.depth[0];
      if (photo === undefined || moved === undefined) throw new Error("lost");
      const before = composePose(invertPose(copy(from)), copy(taken));
      const after = composePose(invertPose(copy(photo.pose)), {
        position: moved.cameraPos,
        rotation: moved.cameraRot,
      });
      // The poses are put together in 32-bit numbers.
      after.position.forEach((v, i) =>
        expect(v).toBeCloseTo(before.position[i] ?? NaN, 4),
      );
      after.rotation.forEach((v, i) =>
        expect(v).toBeCloseTo(before.rotation[i] ?? NaN, 4),
      );
    }),
  );
});
