import type { DepthSample } from "gps-plus-slam-app-framework/state";
import { describe, expect, it } from "vitest";

import type { WindowPhoto } from "./splat-inputs.js";
import {
  bentColour,
  colourSampler,
  type DecodedPhoto,
  photoSeeds,
} from "./worker-train.js";

/** A 4 x 2 photo, every pixel the given colour. */
function solid(rgb: [number, number, number], w = 4, h = 2): DecodedPhoto {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set([...rgb, 255], i * 4);
  return { width: w, height: h, data };
}

describe("colourSampler", () => {
  // Why: the photo may decode at another size than the camera's; a pixel
  // of the camera must read the matching pixel of the photo, and a pixel
  // off the photo reads nothing.
  it("scales camera pixels to the decoded photo", () => {
    const img = solid([0, 0, 0], 4, 2);
    img.data.set([255, 51, 0, 255], (1 * 4 + 3) * 4);
    const at = colourSampler(img, 8, 4);
    expect(at(7.5, 3.5)).toEqual([1, 0.2, 0]);
    expect(at(0, 0)).toEqual([0, 0, 0]);
    expect(at(8, 0)).toBeNull();
    expect(at(-1, 0)).toBeNull();
  });
});

describe("bentColour", () => {
  // Why: the shell's points take their colour from the photo as it was taken,
  // where the bend moved it.
  it("reads a straight place where the lens put it in the photo", () => {
    const K = { fx: 100, fy: 100, cx: 50, cy: 50 };
    const seen: number[][] = [];
    const at = bentColour(
      (u, v) => {
        seen.push([u, v]);
        return [1, 0, 0];
      },
      K,
      { k: 0.4, k2: 0 },
    );
    expect(at(100, 50)).toEqual([1, 0, 0]);
    expect(seen[0]?.[0]).toBeCloseTo(105);
    expect(seen[0]?.[1]).toBeCloseTo(50);
  });
});

describe("photoSeeds", () => {
  const SHELL = { shellDistanceM: 40, shellGridPx: 48 };
  const photo = (over: Partial<WindowPhoto> = {}): WindowPhoto => ({
    name: "a",
    entry: "rec/a",
    train: true,
    camera: {
      image: "a",
      R_w2c_rowmajor: [1, 0, 0, 0, -1, 0, 0, 0, -1],
      t_w2c: [0, 0, 0],
      ...{ fx: 48, fy: 48, cx: 48, cy: 48, width: 96, height: 96 },
    },
    pose: { position: [0, 0, 0], rotation: [0, 0, 0, 1] },
    depth: [],
    shell: false,
    ...over,
  });
  const reading = {
    timestamp: 0,
    cameraPos: [0, 0, 0],
    cameraRot: [0, 0, 0, 1],
    points: [{ screenX: 0.5, screenY: 0.5, depthM: 2 }],
    projectionMatrix: [
      ...[1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1.0002, -1, 0, 0, -0.02, 0],
    ],
  } as unknown as DepthSample;
  const red = () => [1, 0, 0] as const;

  // Why: a photo that grows no shell must add none, or every photo's far
  // points pile up; its readings must become points in its own colour.
  it("gives its readings, and the far shell only when it grows one", () => {
    const near = photoSeeds(photo({ depth: [reading] }), SHELL, red);
    expect(near.shell).toEqual([]);
    expect(near.depth).toHaveLength(1);
    expect(near.depth[0]?.rgb).toEqual([1, 0, 0]);
    expect(near.depth[0]?.X[2]).toBeCloseTo(-2);
    const far = photoSeeds(photo({ shell: true }), SHELL, red);
    expect(far.depth).toEqual([]);
    expect(far.shell).toHaveLength(4);
    for (const { X } of far.shell) expect(Math.hypot(...X)).toBeCloseTo(40);
  });

  // Why: the camera is for the photo freed from the lens's bend, the colours
  // are read from the photo as it was taken.
  it("asks for the shell's colours where the bend put them", () => {
    const asked: number[][] = [];
    const colour = (u: number, v: number) => {
      asked.push([u, v]);
      return [0, 0, 1] as const;
    };
    photoSeeds(photo({ shell: true }), SHELL, colour, { k: 0.4, k2: 0 });
    // The middle of the first square, half a focal length off both ways:
    // 24 px times 1 + 0.4 * (0.25 + 0.25) = 28.8 px from the middle.
    expect(asked[0]?.[0]).toBeCloseTo(48 - 28.8);
    expect(asked[0]?.[1]).toBeCloseTo(48 - 28.8);
  });
});
