/**
 * Why these tests matter: the line is only of use if it lies where the
 * splats lie. The photos' positions reach the trainer through the reader,
 * the plan, the job and the camera's matrix, and the line reaches
 * the file on another way; a shift, a turn or another count of metres on
 * one of the two would put the line beside the picture without any error.
 * So a made-up recording goes both ways here.
 */
import { BlobReader, TextWriter, ZipReader } from "@zip.js/zip.js";
import type { Vector3 } from "gps-plus-slam-app-framework/core";
import { describe, expect, it } from "vitest";

import { plyOf } from "../checks/splat-view/tiny-package.js";
import {
  PACKAGE_FORMAT,
  type PackageManifest,
  stretchAt,
} from "../splat-view/splat-package-format.js";
import { SHORT_PIECES } from "../test-support/splat-trainer-fixtures.js";
import { buildSyntheticRecording } from "../test-support/synthetic-recording.js";
import { readSplatInputs } from "./recording-reader.js";
import { packageFileName, packSplats, splatFileName } from "./save-package.js";
import { planWindowJob } from "./splat-inputs.js";
import type { SplatCameraEntry } from "./splat-js.js";
import { toHundredth } from "./splat-math.js";
import { walkedLine } from "./walked-line.js";
import { windowPlanner } from "./window-plan.js";

/** Where a camera of the trainer is, and the point a metre before it: the
 *  way back from its world-to-camera matrix, whose camera looks along +z. */
function placesOf({ R_w2c_rowmajor: R, t_w2c: t }: SplatCameraEntry) {
  const toWorld = (v: readonly number[]): Vector3 => {
    const axis = (c: number): number =>
      [0, 1, 2].reduce(
        (sum, r) => sum + (R[r * 3 + c] ?? NaN) * ((v[r] ?? 0) - (t[r] ?? NaN)),
        0,
      );
    return [axis(0), axis(1), axis(2)];
  };
  return { eye: toWorld([0, 0, 0]), ahead: toWorld([0, 0, 1]) };
}

/** The line of a walk of these places, one photo a second, and its stretches
 *  with the cameras they train on. */
async function walked(places: readonly Vector3[]) {
  const { file } = await buildSyntheticRecording({
    frames: places.length,
    eyeAt: (i) => places[i] ?? [0, 0, 0],
  });
  const read = await readSplatInputs(file);
  if (read.kind !== "read") throw new Error(read.reason);
  const { inputs } = read;
  const plans = windowPlanner(SHORT_PIECES)(inputs);
  return {
    line: walkedLine(inputs.captures, SHORT_PIECES.jumpSpeedMPerS),
    stretches: plans.map((p) => ({
      ...{ number: p.index + 1, core: p.window.core },
      fromM: toHundredth(p.fromM),
      toM: toHundredth(p.toM),
      cameras: planWindowJob(inputs, p, SHORT_PIECES).photos.map((photo) =>
        placesOf(photo.camera),
      ),
    })),
  };
}

const apart = (a: readonly number[], b: readonly number[]): number =>
  Math.hypot(...a.map((v, i) => v - (b[i] ?? NaN)));

describe("the walked line beside the cameras that are trained on", () => {
  it("lies where they are, and looks where they look", async () => {
    // Not straight and not from the origin; a jump after 30 photos.
    const { line, stretches } = await walked(
      Array.from({ length: 60 }, (_, i): Vector3 => [
        (i < 30 ? 5 : 60) + i * 1.17,
        1.5 + Math.sin(i / 7) / 4,
        -8 + Math.cos(i / 5),
      ]),
    );
    expect(line).toHaveLength(2);
    expect(stretches.length).toBeGreaterThan(1);
    const points = line.flat();
    expect(points).toHaveLength(60);
    for (const { atM, position, look } of points) {
      const own = stretchAt(atM, stretches);
      const [nearest] = [...(own?.cameras ?? [])].sort(
        (a, b) => apart(a.eye, position) - apart(b.eye, position),
      );
      if (nearest === undefined) throw new Error("no camera");
      const { eye, ahead } = nearest;
      // The rounding is at most 0.5 cm an axis.
      expect(apart(eye, position)).toBeLessThan(0.01);
      const looks = ahead.map((v, axis) => v - (eye[axis] ?? NaN));
      expect(apart(look, looks)).toBeLessThan(0.01);
    }
  }, 60_000);

  // Why: a stretch's metres written more roughly than the line's put a
  // point near a seam beside the wrong stretch.
  it("counts its metres so that each point falls in its own stretch", async () => {
    const { line, stretches } = await walked(
      Array.from({ length: 90 }, (_, i): Vector3 => [i * 1.0367, 1.5, 0]),
    );
    expect(stretches.length).toBeGreaterThan(2);
    // Every photo is a point here, so the planner's lists tell where each
    // belongs.
    const points = line.flat();
    expect(points).toHaveLength(90);
    points.forEach(({ atM }, i) => {
      const own = stretches.find((s) => s.core.includes(i))?.number;
      expect([i, stretchAt(atM, stretches)?.number]).toEqual([i, own]);
    });
  }, 60_000);
});

describe("packSplats", () => {
  const MANIFEST: PackageManifest = {
    ...{ format: PACKAGE_FORMAT, version: 1, trainer: "gpu" },
    ...{ placeholder: false, walk: null, line: null },
    stretches: [],
  };
  const entriesOf = async (
    more: Parameters<typeof packSplats>[2],
  ): Promise<Record<string, string>> => {
    const reader = new ZipReader(
      new BlobReader(await packSplats(MANIFEST, new Map(), more)),
    );
    const out: Record<string, string> = {};
    for (const entry of await reader.getEntries()) {
      if (!entry.directory)
        out[entry.filename] = await entry.getData(new TextWriter());
    }
    await reader.close();
    return out;
  };

  // Why: the log is what comes back from a trial on somebody's phone; an empty
  // one would only look like a log that was lost.
  it("holds the log in UTF-8, and no file for an empty one", async () => {
    expect((await entriesOf({ logText: "0:00 20 °C" }))["run-log.txt"]).toBe(
      "0:00 20 °C",
    );
    expect(Object.keys(await entriesOf({ logText: "" }))).toEqual([
      "splat-package.json",
    ]);
    expect(Object.keys(await entriesOf(undefined))).toEqual([
      "splat-package.json",
    ]);
  });

  // Why: a splat no stretch names could not be found again by any reader.
  it("holds only the splats that the manifest names", async () => {
    const ply = new Blob([
      plyOf([{ position: [0, 0, 0], colour: [1, 0, 0], radiusM: 0.1 }]),
    ]);
    const alone = await packSplats(MANIFEST, new Map());
    const stray = await packSplats(MANIFEST, new Map([[1, ply]]));
    expect(stray.size).toBe(alone.size);
  });
});

// Why: the name comes from a person and becomes a file on any system.
it("names its files after the recording, in safe characters", () => {
  expect(packageFileName("My walk/2.zip")).toBe("My-walk-2-splat.zip");
  expect(splatFileName("My walk.zip", "spz")).toBe("My-walk.spz");
  expect(packageFileName("...zip")).toBe("recording-splat.zip");
  expect(splatFileName("x".repeat(200), "ply")).toBe(`${"x".repeat(80)}.ply`);
});
