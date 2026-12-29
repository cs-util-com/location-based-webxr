/**
 * Why these tests matter: the line is only of use if it lies where the
 * splats lie. The photos' positions reach the trainer through the reader,
 * the plan, the job, the camera's matrix and the crop, and the line reaches
 * the file on another way; a shift, a turn or another count of metres on
 * one of the two would put the line beside the picture without any error.
 * So a made-up recording goes the whole way here, through a stand-in for
 * Splat.js that draws a splat where each camera is.
 */
import { BlobReader, TextWriter, ZipReader } from "@zip.js/zip.js";
import type { Vector3 } from "gps-plus-slam-app-framework/core";
import { describe, expect, it, vi } from "vitest";

import { plyOf } from "../checks/splat-view/tiny-package.js";
import {
  openSplatParts,
  readSplatPackage,
} from "../splat-view/read-splat-package.js";
import { stretchAt } from "../splat-view/splat-package-format.js";
import {
  finishCurrent,
  storeAt,
  SHORT_PIECES,
} from "../test-support/splat-trainer-fixtures.js";
import { buildSyntheticRecording } from "../test-support/synthetic-recording.js";
import { readPly } from "./ply-crop.js";
import { readSplatInputs } from "./recording-reader.js";
import { buildPackage, partsToLookAt } from "./save-package.js";
import { planWindowJob } from "./splat-inputs.js";
import type {
  SplatCameraEntry,
  SplatEvent,
  SplatJsModule,
} from "./splat-js.js";
import type { TrainerAdapter } from "./trainer-adapter.js";
import { TRAINER_DEFAULTS } from "./trainer-defaults.js";
import {
  initialTrainerPageState,
  trainerPageActions as A,
} from "./trainer-page-slice.js";
import { createTrainerPageStore } from "./trainer-page-store.js";
import { walkedLine } from "./walked-line.js";
import { windowPlanner } from "./window-plan.js";
import { trainInWorker } from "./worker-train.js";

/** Where a camera of Splat.js's is, and the point a metre before it: the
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
  return [toWorld([0, 0, 0]), toWorld([0, 0, 1])];
}

/** A Splat.js whose model is two splats per camera: one at the camera, one
 *  a metre before it. */
function camerasAsSplats(): SplatJsModule {
  return {
    TRAIN_MAX_DIM: 1600,
    parseCameras: ({ cameras }) => cameras,
    createSession: () => {
      let cameras: readonly SplatCameraEntry[] = [];
      let ended: (e: SplatEvent) => void = () => undefined;
      return {
        on: (type: string, fn: (x: never) => void) => {
          if (type === "event") ended = fn as (e: SplatEvent) => void;
        },
        load: () => Promise.resolve(),
        useKnownCameras: (cams) => {
          cameras = cams as readonly SplatCameraEntry[];
        },
        seed: () => Promise.resolve(),
        start: () => queueMicrotask(() => ended({ kind: "train-complete" })),
        pause: () => undefined,
        evalFramePsnr: () => Promise.resolve(30),
        evalTestPsnr: () => Promise.resolve({ psnr: 24 }),
        exportPlyBlob: () => {
          const splats = cameras.flatMap(placesOf).map((position) => ({
            position,
            colour: [1, 0, 0] as const,
            radiusM: 0.1,
          }));
          return Promise.resolve(new Blob([plyOf(splats)]));
        },
        dispose: () => undefined,
        trainer: { iter: 1, camMeta: [{}] },
      };
    },
  };
}

const adapter: TrainerAdapter = {
  kind: "gpu",
  probe: () => Promise.resolve({ kind: "ready" }),
  trainWindow: (request, _events, signal) => {
    const job = planWindowJob(
      request.inputs,
      request.window,
      1,
      TRAINER_DEFAULTS,
    );
    return trainInWorker(
      { type: "train", job, photos: job.photos.map(() => new Blob()) },
      () => undefined,
      signal,
      {
        load: () => Promise.resolve(camerasAsSplats()),
        decode: () =>
          Promise.resolve({
            width: 1,
            height: 1,
            data: new Uint8ClampedArray(4),
          }),
        clock: {
          now: () => performance.now(),
          setTimeout: (fn, ms) => setTimeout(fn, ms),
          clearTimeout: (id) => clearTimeout(id as NodeJS.Timeout),
        },
      },
    );
  },
  judge: () => ({ verdict: "good", reasons: [], say: "" }),
};

/** Reads, trains and saves a walk of these places, one photo a second. */
async function saved(places: readonly Vector3[], log?: string) {
  const { file } = await buildSyntheticRecording({
    frames: places.length,
    eyeAt: (i) => places[i] ?? [0, 0, 0],
  });
  let currentLog = log ?? "";
  const download = vi.fn((_file: Blob) => Promise.resolve(true));
  const { store, sides, probe, chooseRecording, save } = createTrainerPageStore(
    {
      adapter,
      read: (f) => readSplatInputs(f),
      plan: windowPlanner(SHORT_PIECES),
      stepGain: () => 1,
      line: (captures) => walkedLine(captures, TRAINER_DEFAULTS.jumpSpeedMPerS),
      write: () => Promise.reject(new Error("no file was picked")),
      download,
      ...(log === undefined
        ? {}
        : {
            logText: () => currentLog,
            onSave: (note) => {
              currentLog += "\n" + note.kind;
            },
          }),
    },
  );
  const reached = (phase: string) =>
    vi.waitFor(() => expect(store.getState().phase).toBe(phase), 30_000);
  await probe();
  chooseRecording(file);
  await reached("census");
  store.dispatch(A.trainingStarted());
  await reached("done");
  await save(Promise.resolve({ kind: "unavailable" }));
  const blob = download.mock.calls[0]?.[0];
  if (blob === undefined) throw new Error(store.getState().save.error ?? "");
  const pkg = await readSplatPackage(blob);
  if (pkg.kind === "refused") throw new Error(pkg.refusal.sentence);
  return { pkg, blob, state: store.getState(), plans: sides.plans.get("r1") };
}

// A file needs the live log up to packing, even if later save events change it.
it("saves the UTF-8 log at packing time and omits it without a log", async () => {
  const logOf = async (text?: string) => {
    const { blob } = await saved([[0, 1.5, 0]], text);
    const reader = new ZipReader(new BlobReader(blob));
    try {
      const entry = (await reader.getEntries()).find(
        (e) => e.filename === "run-log.txt",
      );
      return entry && !entry.directory
        ? await entry.getData(new TextWriter())
        : null;
    } finally {
      await reader.close();
    }
  };
  expect(await logOf()).toBeNull();
  expect(await logOf("0:00 20 °C")).toBe("0:00 20 °C\nstarted");
});

const apart = (a: readonly number[], b: readonly number[]): number =>
  Math.hypot(...a.map((v, i) => v - (b[i] ?? NaN)));

describe("the walked line in a saved package", () => {
  it("lies where the splats lie, and looks where the camera looked", async () => {
    // Not straight and not from the origin; a jump after 30 photos.
    const { pkg } = await saved(
      Array.from({ length: 60 }, (_, i): Vector3 => [
        (i < 30 ? 5 : 60) + i * 1.17,
        1.5 + Math.sin(i / 7) / 4,
        -8 + Math.cos(i / 5),
      ]),
    );
    const { line, stretches } = pkg.manifest;
    expect(line).toHaveLength(2);
    expect(stretches).toHaveLength(2);
    let looked = 0;
    for (const { number } of stretches) {
      const read = await pkg.readStretch(number);
      if (read.kind === "refused") throw new Error(read.refusal.sentence);
      const places = readPly(read.bytes).positions;
      for (const { atM, position, look } of (line ?? []).flat()) {
        if (stretchAt(atM, stretches)?.number !== number) continue;
        const nearest = places.reduce(
          (best, place, i) =>
            i % 2 === 0 && apart(place, position) < best.apart
              ? { apart: apart(place, position), i }
              : best,
          { apart: Infinity, i: -1 },
        );
        // The rounding is at most 0.5 cm an axis.
        expect(nearest.apart).toBeLessThan(0.01);
        const eye = places[nearest.i] ?? [NaN, NaN, NaN];
        const ahead = places[nearest.i + 1] ?? [NaN, NaN, NaN];
        expect(
          apart(
            look,
            ahead.map((v, axis) => v - (eye[axis] ?? NaN)),
          ),
        ).toBeLessThan(0.01);
        looked++;
      }
    }
    expect(looked).toBe(60);
  }, 60_000);

  // Why: a stretch's metres written more roughly than the line's put a
  // point near a seam beside the wrong stretch.
  it("counts its metres so that each point falls in its own stretch", async () => {
    const { pkg, plans } = await saved(
      Array.from({ length: 90 }, (_, i): Vector3 => [i * 1.0367, 1.5, 0]),
    );
    const { line, stretches } = pkg.manifest;
    expect(stretches.length).toBeGreaterThan(2);
    // Every photo is a point here, so the planner's lists tell where each
    // belongs.
    const points = (line ?? []).flat();
    expect(points).toHaveLength(90);
    points.forEach(({ atM }, i) => {
      const own = plans?.find((p) => p.window.core.includes(i))?.index;
      const found = stretchAt(atM, stretches);
      expect([i, found?.number]).toEqual([i, (own ?? NaN) + 1]);
    });
  }, 60_000);

  it("is the store's line, of a walk of one stretch with two photos in one place", async () => {
    const { pkg, state, blob } = await saved(
      Array.from({ length: 24 }, (_, i): Vector3 => [
        Math.max(0, i - 1) * 0.6,
        1.5,
        0,
      ]),
    );
    expect(pkg.manifest.stretches).toHaveLength(1);
    expect(pkg.manifest.line).toEqual(state.recording?.line);
    expect(pkg.manifest.line?.[0]?.[0]?.atM).toBe(0);
    expect(pkg.manifest.line?.[0]?.at(-1)?.atM).toBe(13.2);
    expect(blob.size).toBeLessThan(20_000);
  }, 60_000);

  // Why: stretches kept without their recording may have no line, and a
  // page that was never given a recording has none either.
  it("is null where the page has no line", async () => {
    const windows = [
      { ...(await saved([[0, 1.5, 0]])).state.windows[0]!, decision: null },
    ];
    const ply = new Blob([
      plyOf([{ position: [0, 0, 0], colour: [1, 0, 0], radiusM: 0.1 }]),
    ]);
    const pkg = await readSplatPackage(
      await buildPackage(
        { ...initialTrainerPageState("gpu"), windows },
        { splats: new Map([["w0", ply]]) },
      ),
    );
    expect(pkg).toMatchObject({
      kind: "read",
      lineDamaged: false,
      manifest: { line: null },
    });
  }, 60_000);
});

// Why: the viewer opens a walk before it is saved. What it shows must be what
// the file would hold.
describe("what the viewer is handed", () => {
  const PLY = new Blob([
    plyOf([{ position: [0, 0, 0], colour: [1, 0, 0], radiusM: 0.1 }]),
  ]);
  const finished = () => {
    const store = storeAt(3, "gpu");
    store.dispatch(A.trainingStarted());
    finishCurrent(store, "good");
    finishCurrent(store, "poor");
    finishCurrent(store, "weak");
    return store.getState();
  };
  const splats = new Map([
    ["w0", PLY],
    ["w1", PLY],
  ]);
  const numbers = (look: number | null, state = finished()) => {
    const parts = partsToLookAt(state, { splats }, look);
    if (parts === null) return null;
    const read = openSplatParts(parts);
    if (read.kind === "refused") throw new Error(read.refusal.sentence);
    expect([...parts.splats.values()].every((b) => b === PLY)).toBe(true);
    return read.manifest.stretches.map((s) => s.number);
  };

  it("is the walk as saved, wherever it is opened", () => {
    expect(numbers(null)).toEqual([1, 2]);
    expect(numbers(1)).toEqual([1, 2]);
    expect(numbers(2)).toEqual([1, 2]);
  });

  // Why: a part that failed has nothing to show, and one that is trained
  // again no longer has what the link was made for.
  it("leaves out a part that has no splat of its own", () => {
    const state = finished();
    const with0 = (over: object) => ({
      ...state,
      windows: state.windows.map((w) =>
        w.index === 0 ? { ...w, ...over } : w,
      ),
    });
    expect(numbers(null, with0({ outcome: "failed" }))).toEqual([2]);
    expect(numbers(null, with0({ status: "queued" }))).toEqual([2]);
    expect(numbers(1, with0({ outcome: "failed" }))).toBeNull();
  });

  it("is nothing where there is no splat", () => {
    expect(numbers(3)).toBeNull();
    expect(partsToLookAt(finished(), { splats: new Map() }, null)).toBeNull();
  });
});
