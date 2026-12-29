import { configureStore } from "@reduxjs/toolkit";
import { readPhotoPositions } from "gps-plus-slam-app-framework/ar/photo-positions-file";
import { describe, expect, it, vi } from "vitest";

import { correctedJob } from "../splat-trainer/corrected-job.js";
import { createKeptPositions } from "../splat-trainer/kept-positions.js";
import type { LineUp } from "../splat-trainer/line-up.js";
import { createPiecePositions } from "../splat-trainer/piece-positions.js";
import {
  readRecordingPositions,
  readSplatInputs,
} from "../splat-trainer/recording-reader.js";
import { notLinedUp } from "../splat-trainer/trainer-adapter.js";
import { TRAINER_DEFAULTS } from "../splat-trainer/trainer-defaults.js";
import { windowPlanner } from "../splat-trainer/window-plan.js";
import { buildSyntheticRecording } from "../test-support/synthetic-recording.js";
import {
  createLiveRun,
  type LiveRunDeps,
  type LiveWorker,
} from "./live-run.js";
import { liveActions, liveReducer } from "./live-slice.js";
import { liveSwitches } from "./live-switches.js";
import type { FromLive, ToLive } from "./live-trainer.js";

function bed(over: Partial<LiveRunDeps> = {}) {
  const store = configureStore({ reducer: liveReducer });
  const lines: string[] = [];
  const shares: number[] = [];
  const sent: ToLive["type"][] = [];
  const terminate = vi.fn();
  const shown: Blob[] = [];
  let worker: LiveWorker | null = null;
  const spawn = vi.fn(
    () =>
      (worker = {
        postMessage: (m: ToLive) => {
          sent.push(m.type);
          if (m.type === "pace") shares.push(m.share);
        },
        ...{ terminate, onmessage: null, onerror: null },
      }),
  );
  const say = (data: FromLive): void => worker?.onmessage?.({ data });
  const run = createLiveRun({
    ...{ store, settings: TRAINER_DEFAULTS, switches: liveSwitches("") },
    ...{ spawn, now: () => 0, plan: windowPlanner() },
    probe: () => Promise.resolve({ kind: "ready" }),
    read: (file) => readSplatInputs(file),
    readPhotos: (_, entries) =>
      Promise.resolve(entries.map(() => new Blob(["jpg"]))),
    line: () => [],
    decode: () => Promise.resolve({ close() {} } as ImageBitmap),
    makeView: () => ({
      ...{ begin() {}, home() {}, repaint() {}, dispose() {} },
      show: (ply) => {
        shown.push(ply);
        return Promise.resolve();
      },
    }),
    log: { begin() {}, line: (t) => lines.push(t), text: () => "" },
    ...over,
  });
  return { shares, store, lines, sent, terminate, spawn, run, shown, say };
}

describe("createLiveRun", () => {
  // Why this test matters: the programs are built before there is a recording,
  // and the same worker has to get it.
  it("hands the recording to the worker it warmed up", async () => {
    const b = bed();
    const { file } = await buildSyntheticRecording({ frames: 6 });
    await b.run.open(file);
    expect(b.sent).toEqual(["warm", "open"]);
    expect(b.spawn).toHaveBeenCalledOnce();
    expect(b.store.getState().shows).toBe("photo");
  });

  // Why this test matters: a device takes the picture's memory back when it
  // runs short. A trainer that went on would hold most of it, unseen.
  it("ends the training when the picture is lost, and logs why", async () => {
    const b = bed();
    // The worker is started once the device is known to be able to.
    await Promise.resolve();
    await Promise.resolve();
    b.run.pictureLost();
    expect(b.terminate).toHaveBeenCalledOnce();
    expect(b.store.getState().phase).toBe("failed");
    expect(b.lines.join()).toContain("memory back");
  });

  // Why this test matters: reading goes on after the picture is lost, and
  // would start a second worker that nothing ends.
  it("starts no new worker when the picture was lost while reading", async () => {
    let reads = 0;
    const b = bed({
      readPhotos: (_, entries) => {
        if (++reads === 2) b.run.pictureLost();
        return Promise.resolve(entries.map(() => new Blob(["jpg"])));
      },
    });
    const { file } = await buildSyntheticRecording({ frames: 6 });
    await b.run.open(file);
    expect(reads).toBe(2);
    expect(b.sent).toEqual(["warm"]);
    expect(b.spawn).toHaveBeenCalledOnce();
  });

  // Why this test matters: the page then says that what one sees can be saved,
  // and the splat of the round that failed is not what is in the file.
  it("shows the kept round again when a later one fails", async () => {
    const b = bed();
    const { file } = await buildSyntheticRecording({ frames: 6 });
    await b.run.open(file);
    const [good, late] = [new Blob(["good"]), new Blob(["late"])];
    b.say({ type: "step", step: 3000, from: 0, until: 3000 });
    b.say({
      ...{ type: "round", ply: good },
      result: {
        ...{ round: 1, step: 3000, splats: 1, photosUsed: 5 },
        ...{ heldOutDb: 21, atCameraDb: 22 },
        speed: { rest: { steps: 1, s: 1 }, moving: { steps: 0, s: 0 } },
      },
    });
    b.run.continueRun();
    b.say({ type: "splat", step: 3500, ply: late });
    expect(b.shown.at(-1)).toBe(late);
    b.say({ type: "failed", say: "The graphics card stopped." });
    expect(b.shown.at(-1)).toBe(good);
    expect(b.terminate).toHaveBeenCalledOnce();
  });
});

/** The page's own way to the positions, over what `inZip` holds. */
const placing = (stored: string | null, lineUp: LineUp) =>
  createPiecePositions({
    inRecording: () => Promise.resolve(stored),
    kept: createKeptPositions(null),
    lineUp: () => Promise.resolve(lineUp),
    ...{ library: () => "1", now: () => 0 },
  });
const ROUND: FromLive = {
  ...{ type: "round", ply: new Blob(["ply"]) },
  result: {
    ...{ round: 1, step: 3000, splats: 1, photosUsed: 5 },
    ...{ heldOutDb: 21, atCameraDb: 22 },
    speed: { rest: { steps: 1, s: 1 }, moving: { steps: 0, s: 0 } },
  },
};

describe("the photos' positions", () => {
  /** A calculation that finds every photo where it was recorded. */
  const lineUp: LineUp = ({ job }, { onFraction }) => {
    onFraction(0.5);
    const photos = job.photos.map((p, index) => ({
      ...{ index, ...p.pose, heldOut: !p.train, carried: false },
    }));
    const lens = { fx: 40, fy: 40, cx: 31.5, cy: 23.5, k: 0.02, k2: 0 };
    const result = { photos, lens, photoSize: { width: 64, height: 48 } };
    const made = correctedJob(job, result, result.photoSize);
    if (made.kind === "unusable") throw new Error(made.why);
    const said = { ...notLinedUp(photos.length, "").said, used: true };
    return Promise.resolve({ corrected: made, result, said });
  };

  async function opened(place: LiveRunDeps["place"]) {
    const stages: string[] = [];
    const messages: ToLive[] = [];
    const b = bed({
      ...(place === undefined ? {} : { place }),
      spawn: () => ({
        postMessage: (m) => void messages.push(m),
        ...{ terminate() {}, onmessage: null, onerror: null },
      }),
    });
    b.store.subscribe(() => stages.push(b.store.getState().stage));
    const { file } = await buildSyntheticRecording({ frames: 40 });
    await b.run.open(file);
    const open = messages.find((m) => m.type === "open");
    return { ...b, stages, open };
  }

  // Why this test matters: a person who sees "Lining up the photos" waits for
  // minutes; with stored positions there is nothing to wait for. The trainer
  // must get the very same work.
  it("stored in the recording, train the same job without the stage", async () => {
    let file: string | null = null;
    const calculating = placing(null, lineUp);
    const first = await opened(async (...asked) => {
      const made = await calculating(...asked);
      if (made.kind === "corrected") file = made.file;
      return made;
    });
    expect(first.stages).toContain("lining-up");
    expect(first.open).toMatchObject({ bend: { k: 0.02, k2: 0 } });
    const never = vi.fn(lineUp);
    const second = await opened(placing(file, never));
    expect(never).not.toHaveBeenCalled();
    expect(second.stages).not.toContain("lining-up");
    expect(second.lines).toContain("positions from the recording");
    expect(second.open).toEqual(first.open);
  });

  // Why this test matters: whoever gets the zip gets the exact positions only
  // when the splat was trained on them; the recorded ones are no result.
  it("go into the package when they were trained on, and only then", async () => {
    const packed = async (place: LiveRunDeps["place"]) => {
      const b = await openedWithRound(place);
      const zip = await b.run.pack();
      return zip === null ? null : readRecordingPositions(zip, "");
    };
    const text = await packed(placing(null, lineUp));
    expect(readPhotoPositions(text ?? "")).toMatchObject({
      positions: { pieces: [{ photos: { length: 40 } }] },
    });
    expect(await packed(undefined)).toBeNull();
    const failing: LineUp = () =>
      Promise.resolve(notLinedUp(40, "too few points"));
    expect(await packed(placing(null, failing))).toBeNull();
  });

  async function openedWithRound(place: LiveRunDeps["place"]) {
    const b = bed(place === undefined ? {} : { place });
    const { file } = await buildSyntheticRecording({ frames: 40 });
    await b.run.open(file);
    b.say({ type: "step", step: 3000, from: 0, until: 3000 });
    b.say(ROUND);
    return b;
  }
});

async function inAr() {
  let ms = 0;
  const b = bed({ switches: liveSwitches("?beside=ar"), now: () => ms });
  const { file } = await buildSyntheticRecording({ frames: 6 });
  await b.run.open(file);
  b.say({ type: "step", step: 1, from: 0, until: 3000 });
  b.say({ type: "splat", step: 1, ply: new Blob() });
  b.store.dispatch(liveActions.arSupported(true));
  let frame = () => {};
  let leave = () => {};
  const close = vi.fn(() => leave());
  const finished = b.run.startAr(
    (events) =>
      new Promise<void>((resolve) => {
        leave = resolve;
        frame = () => events.frame(null);
        events.ready(["camera-access"], close);
      }),
  );
  return {
    ...b,
    close,
    finished,
    leave: () => leave(),
    tick: (time: number) => {
      ms = time;
      frame();
    },
  };
}

// Why this test matters: the last idle part separates heat from training load.
it("runs five timed parts in order and closes AR", async () => {
  const b = await inAr();
  for (let i = 0; i < 5; i++) {
    b.tick(i * 90000 + 5000);
    expect(b.store.getState().ar).toMatchObject({ part: i + 1, left: 85 });
    b.tick((i + 1) * 90000);
  }
  expect(b.close).toHaveBeenCalledOnce();
  await b.finished;
  expect(b.shares).toEqual([0, 0.25, 0.5, 1, 0, 1]);
  expect(b.store.getState().ar.results).toHaveLength(5);
  expect(b.lines.join()).toContain("camera-access");
  expect(b.lines.filter((line) => line.includes("p95Ms"))).toHaveLength(5);
  expect(b.lines.join()).not.toContain("ended early");
});

// Why this test matters: leaving the camera must preserve even the partial part.
it("keeps completed and partial numbers on early exit", async () => {
  const b = await inAr();
  b.tick(90000);
  b.tick(96000);
  b.say({ type: "step", step: 11, from: 0, until: 3000 });
  b.tick(97000);
  b.leave();
  await b.finished;
  expect(b.store.getState().ar.results).toMatchObject([
    { pictures: 0 },
    { pictures: 2, steps: 10, stepsPerS: 5 },
  ]);
  expect(b.lines.join()).toContain("ended early");
});

// Why this test matters: the picture has to be the one that Save writes, and
// behind the camera nothing can be drawn.
it("shows the kept round after a failure in AR, once the camera is gone", async () => {
  const b = await inAr();
  const best = new Blob(["best"]);
  b.say({
    type: "round",
    ply: best,
    result: {
      ...{ round: 1, step: 3000, splats: 1, photosUsed: 5 },
      ...{ heldOutDb: 21, atCameraDb: 22 },
      speed: { rest: { steps: 1, s: 1 }, moving: { steps: 0, s: 0 } },
    },
  });
  b.say({ type: "splat", step: 3500, ply: new Blob(["later"]) });
  const before = b.shown.length;
  b.say({ type: "failed", say: "The card gave up." });
  expect(b.close).toHaveBeenCalledOnce();
  await b.finished;
  expect(b.shown.slice(before)).toEqual([best]);
  expect(b.store.getState().ar.status).toBe("done");
});

// Why this test matters: a suspended page cannot finish a draw to release the worker.
it("acknowledges outstanding and new splats once, continues and draws only the latest on exit", async () => {
  const b = await inAr();
  expect(b.sent.filter((t) => t === "shown")).toHaveLength(1);
  b.say({
    type: "round",
    ply: new Blob(),
    result: {
      round: 1,
      step: 3000,
      splats: 1,
      photosUsed: 5,
      heldOutDb: 21,
      atCameraDb: 22,
      speed: { rest: { steps: 1, s: 1 }, moving: { steps: 0, s: 0 } },
    },
  });
  expect(b.sent).toContain("continue");
  const ply = new Blob(["new"]);
  b.say({ type: "splat", step: 3500, ply });
  expect(b.sent.filter((t) => t === "shown")).toHaveLength(2);
  expect(b.shown).toHaveLength(1);
  b.leave();
  await b.finished;
  expect(b.shown).toHaveLength(2);
  expect(b.shown.at(-1)).toBe(ply);
  expect(b.sent.filter((t) => t === "shown")).toHaveLength(2);
});
