import { pinholeFromProjection } from "gps-plus-slam-app-framework/utils/pinhole-from-projection";
import { describe, expect, it } from "vitest";

import {
  sceneDepthSample,
  sceneProjection,
  sceneWalk,
} from "../checks/splat-scene/splat-scene.js";
import { splatCamera, type WindowJob } from "../splat-trainer/splat-inputs.js";
import { ROW } from "./start-discs.js";
import { startModel } from "./start-model.js";

const [WIDTH, HEIGHT] = [48, 80];
const P = sceneProjection(WIDTH, HEIGHT);

function jobOf(maxSplats: number): WindowJob {
  const poses = sceneWalk("straight", 6);
  const K = pinholeFromProjection(P, WIDTH, HEIGHT);
  return {
    photos: poses.map((pose, i) => ({
      ...{ name: `f${String(i)}`, entry: "", train: true, pose },
      camera: splatCamera(`f${String(i)}`, pose, K, WIDTH, HEIGHT),
      depth: [sceneDepthSample(pose, P, 12, i * 500)],
      shell: i === 0,
    })),
    ...{ evalFrames: [], trainPositions: poses.map((p) => p.position) },
    ...{ maxIters: 1, deadlineMs: 1, prepareCapMs: 1, keepM: 30 },
    ...{ seedVoxelM: 0.05, shellVoxelM: 1 },
    ...{ shellDistanceM: 40, shellGridPx: 16, etaMinIterations: 1, maxSplats },
  };
}
const images = Array.from({ length: 6 }, () => ({
  ...{ width: WIDTH, height: HEIGHT },
  data: new Uint8ClampedArray(WIDTH * HEIGHT * 4).fill(200),
}));

describe("startModel", () => {
  // Why this test matters: the trainer cuts off what is too much at the end.
  // There lie the far shell, without which outdoors has no background, and the
  // discs of the last photos.
  it("thins the discs to fit and leaves the shell whole", () => {
    const all = startModel(jobOf(1e6), images, { discs: true });
    const shell = all.n - all.discs;
    expect(shell).toBeGreaterThan(0);
    const most = shell + Math.floor(all.discs / 2);
    const some = startModel(jobOf(most), images, { discs: true });
    expect(some.n).toBe(most);
    expect(some.n - some.discs).toBe(shell);
    // Spread over all photos: the last disc is still among them.
    const row = (m: typeof all, i: number) => [
      ...m.data.subarray(i * ROW, i * ROW + 3),
    ];
    expect(row(some, some.discs - 1)).toEqual(row(all, all.discs - 1));
  });

  // Why this test matters: without discs the shell is at the end of the list
  // too. Cut there, a small limit takes the whole background away.
  it("thins the library's own start evenly, the shell with it", () => {
    const all = startModel(jobOf(1e6), images, { discs: false });
    const [eye] = jobOf(1).trainPositions;
    const farOf = (m: typeof all): number => {
      let far = 0;
      for (let i = 0; i < m.n; i++) {
        const away = [0, 1, 2].map(
          (k) => (m.data[i * ROW + k] ?? 0) - (eye?.[k] ?? 0),
        );
        // The shell stands 40 m away, the room's walls much nearer.
        if (Math.hypot(...away) > 25) far++;
      }
      return far / m.n;
    };
    expect(farOf(all)).toBeGreaterThan(0);
    const some = startModel(jobOf(10_000), images, { discs: false });
    expect(some.n).toBe(10_000);
    expect(some.data).toHaveLength(10_000 * ROW);
    expect(farOf(some)).toBeGreaterThan(farOf(all) / 2);
  });
});
