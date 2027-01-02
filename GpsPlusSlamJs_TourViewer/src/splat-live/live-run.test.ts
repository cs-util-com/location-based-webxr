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
import { TRAINER_DEFAULTS } from "../splat-trainer/trainer-defaults.js";
import { windowPlanner } from "../splat-trainer/window-plan.js";
import { buildSyntheticRecording } from "../test-support/synthetic-recording.js";
import { measuredLine } from "../test-support/measured-line.js";
import {
  type PackageManifest,
  type SplatFileKind,
  stretchPath,
} from "../splat-view/splat-package-format.js";
import { withZipBlobDirectory } from "../zip-blob.js";
import {
  createLiveRun,
  type LiveRunDeps,
  type LiveWorker,
} from "./live-run.js";
import { liveActions, liveReducer } from "./live-slice.js";
import { liveSwitches } from "./live-switches.js";
import type { FromLive, ToLive } from "./live-trainer.js";
import type { LiveView } from "./live-view.js";

/** What a splat brings along for a run that goes on from it. */
const CARRY = { radius: 3, lastRefine: 0 };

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
    takeIn: (file) => Promise.resolve(file),
    read: (file) => readSplatInputs(file),
    readPhotos: (_, entries) =>
      Promise.resolve(entries.map(() => new Blob(["jpg"]))),
    line: () => [],
    decode: () => Promise.resolve({ close() {} } as ImageBitmap),
    makeView: () => ({
      ...{ begin() {}, home() {}, repaint() {}, dispose() {}, measure() {} },
      show: (ply) => {
        shown.push(ply);
        return Promise.resolve();
      },
    }),
    log: {
      begin() {},
      resume() {},
      line: (t) => lines.push(t),
      text: () => "",
    },
    toSpz: async (ply) => new Blob([`spz of ${await ply.text()}`]),
    forEditor: async (ply) => new Blob([`turned ${await ply.text()}`]),
    join: () => Promise.reject(new Error("not here")),
    joinMost: 0,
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

  // Why this test matters: on a phone every small read of the picked file
  // waits. One step that still read that file would bring the minutes back.
  it("reads the recording only from its copy in memory", async () => {
    const { file } = await buildSyntheticRecording({ frames: 6 });
    const copy = new Blob([file]);
    const read: Blob[] = [];
    const b = bed({
      takeIn: () => Promise.resolve(copy),
      read: (from) => {
        read.push(from);
        return readSplatInputs(from);
      },
      readPhotos: (from, entries) => {
        read.push(from);
        return Promise.resolve(entries.map(() => new Blob(["jpg"])));
      },
    });
    await b.run.open(file);
    expect(read).toHaveLength(3);
    expect(read.every((from) => from === copy)).toBe(true);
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

  // Why this test matters: half an hour of work is in the picture when the card
  // gives up. That splat, and no older one, must be what Save writes.
  it("saves the newest splat shown when the run fails, without a score", async () => {
    const b = bed();
    const { file } = await buildSyntheticRecording({ frames: 6 });
    await b.run.open(file);
    b.say({ type: "splat", step: 0, ply: new Blob(["start"]), carry: CARRY });
    await settled();
    expect(b.run.pack()).toBeNull();
    b.say({ type: "step", step: 1000, from: 0, until: 8000 });
    for (const step of [500, 1000]) {
      const ply = new Blob([`splat ${String(step)}`]);
      b.say({ type: "splat", step, ply, carry: CARRY });
      await settled();
    }
    b.say({ type: "failed", say: "The graphics card stopped." });
    expect(b.terminate).toHaveBeenCalledOnce();
    expect(await savedSplat(b.run)).toBe("spz of splat 1000");
    expect(b.store.getState().kept).toEqual({ step: 1000, result: null });
  });

  // Why this test matters: the run ends once. The file is the scored splat, and
  // the trainer's memory has to go back to the device at once.
  it("saves the scored splat at the end, and lets the trainer go", async () => {
    const b = bed();
    const { file } = await buildSyntheticRecording({ frames: 6 });
    await b.run.open(file);
    b.say({ type: "step", step: 8000, from: 0, until: 8000 });
    b.say({
      type: "splat",
      step: 7500,
      ply: new Blob(["before"]),
      carry: CARRY,
    });
    await settled();
    b.say(ENDED);
    await settled();
    expect(b.shown).toHaveLength(2);
    expect(b.terminate).toHaveBeenCalledOnce();
    expect(b.lines.at(-1)).toMatch(/held out 21\.00 dB/);
    expect(await savedSplat(b.run)).toBe("spz of ply");
  });

  // Why this test matters: a tap that does not fit must not reach the worker,
  // where it could end the run for good; and the log must tell what was tapped.
  it("passes on Pause, Continue and Good enough only where they fit", async () => {
    let ms = 0;
    const b = bed({ now: () => ms });
    const { file } = await buildSyntheticRecording({ frames: 6 });
    await b.run.open(file);
    b.run.pause();
    b.run.goodEnough();
    expect(b.sent).toEqual(["warm", "open"]);
    b.say({ type: "step", step: 900, from: 0, until: 8000 });
    b.run.goodEnough();
    b.run.goOn();
    b.run.pause();
    b.run.goOn();
    b.run.pause();
    ms = 65_000;
    b.run.goodEnough();
    b.run.pause();
    expect(b.sent.slice(2)).toEqual(["pause", "pause", "pause", "finish"]);
    expect(b.lines.filter((l) => l.includes("at step 900"))).toEqual([
      "paused at step 900, 0.0 s after the file",
      "continued at step 900, 0.0 s after the file",
      "paused at step 900, 0.0 s after the file",
      "good enough at step 900, 65.0 s after the file",
    ]);
  });

  // Why this test matters: an hour's pause or a long look round, counted as
  // work, would make the time left many times too long.
  it("leaves Pause and the finger's rests out of the time left", async () => {
    let ms = 0;
    let move: (moving: boolean) => void = () => {};
    const b = bed({
      now: () => ms,
      makeView: (hooks) => {
        move = hooks.onMoving;
        return {
          ...{
            begin() {},
            home() {},
            repaint() {},
            dispose() {},
            measure() {},
          },
          show: () => Promise.resolve(),
        };
      },
    });
    const { file } = await buildSyntheticRecording({ frames: 6 });
    await b.run.open(file);
    let step = 0;
    const work = (seconds: number) => {
      for (let i = 0; i < seconds; i++) {
        ms += 1000;
        step += 10;
        b.say({ type: "step", step, from: 0, until: 8000 });
      }
    };
    work(5);
    expect(b.store.getState().minutes).toBeNull();
    work(15);
    expect(b.store.getState().minutes).toBe(13);
    b.run.pause();
    ms += 3_600_000;
    b.run.goOn();
    move(true);
    ms += 600_000;
    move(false);
    work(30);
    expect(b.store.getState().minutes).toBe(13);
    work(60);
    expect(b.store.getState().minutes).toBe(12);
  });
});

/** Lets what was shown or saved come to its end. */
const settled = () => new Promise((resolve) => setTimeout(resolve));
/** The splat's entry of what Save writes. */
async function savedSplat(
  run: ReturnType<typeof createLiveRun>,
  kind: SplatFileKind = "spz",
) {
  const zip = await run.pack();
  if (zip === null) throw new Error("nothing to save");
  return withZipBlobDirectory(zip, async (dir) =>
    (await dir.read(stretchPath(1, kind))).text(),
  );
}

describe("the files of the splat", () => {
  async function ended(toSpz?: LiveRunDeps["toSpz"]) {
    const b = bed(toSpz === undefined ? {} : { toSpz });
    const { file } = await buildSyntheticRecording({ frames: 6 });
    await b.run.open(file);
    b.say({ type: "step", step: 8000, from: 0, until: 8000 });
    b.say(ENDED);
    await settled();
    return b;
  }

  // Why this test matters: half an hour of training is in this one save. It
  // must not fail for a file format, and the log must tell why the file is
  // eight times as large.
  it("saves the PLY where no SPZ can be made, and logs why", async () => {
    const b = await ended(() => Promise.reject(new Error("no worker")));
    expect(await savedSplat(b.run, "ply")).toBe("ply");
    expect(b.lines.at(-1)).toBe("no SPZ, the PLY is used: no worker");
    expect(await b.run.files()).toMatchObject({ spz: null });
  });

  // Why this test matters: an editor turns what it opens, so its files are
  // turned the other way first. The splat in the zip must not be: the viewer,
  // the walked line and the poses are in the recording's frame.
  it("turns the exported files, and not the splat in the zip", async () => {
    const b = await ended();
    const files = await b.run.files();
    expect(await files?.ply.text()).toBe("turned ply");
    expect(await files?.spz?.text()).toBe("spz of turned ply");
    expect(await savedSplat(b.run)).toBe("spz of ply");
  });

  // Why this test matters: an SPZ takes a phone seconds, and a second look at
  // the export or a second save is one tap.
  it("makes each SPZ of a splat once", async () => {
    const toSpz = vi.fn(() => Promise.resolve(new Blob(["small"])));
    const b = await ended(toSpz);
    await b.run.files();
    await savedSplat(b.run);
    await b.run.files();
    await savedSplat(b.run);
    expect(toSpz).toHaveBeenCalledTimes(2);
  });

  // Why this test matters: before the first renewal there is only the start.
  it("are none before there is a splat to save", () => {
    expect(bed().run.files()).toBeNull();
  });

  // Why this test matters: the poses are those the trainer had, of every photo
  // it used; the names must be the recording's own, to find the photos by.
  it("come with the poses of all photos in the zip", async () => {
    const zip = await (await ended()).run.pack();
    if (zip === null) throw new Error("nothing to save");
    const text = await withZipBlobDirectory(zip, async (dir) =>
      (await dir.read("poses.json")).text(),
    );
    const { photos } = JSON.parse(text) as {
      photos: { name: string; use: string; position: string }[];
    };
    expect(photos).toHaveLength(6);
    expect(new Set(photos.map((p) => p.use))).toEqual(
      new Set(["trained", "held-out"]),
    );
    for (const p of photos) {
      expect(p.name).toMatch(/^images\//);
      expect(p.position).toBe("recorded");
    }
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
const ENDED: FromLive = {
  ...{ type: "ended", ply: new Blob(["ply"]), carry: CARRY },
  result: {
    ...{ step: 8000, splats: 1, photosUsed: 5 },
    ...{ heldOutDb: 21, atCameraDb: 22 },
    speed: { steps: 1, s: 1, restedS: 0 },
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
    return Promise.resolve({ kind: "corrected", corrected: made, result });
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
      const b = await openedToTheEnd(place);
      const zip = await b.run.pack();
      return zip === null ? null : readRecordingPositions(zip, "");
    };
    const text = await packed(placing(null, lineUp));
    expect(readPhotoPositions(text ?? "")).toMatchObject({
      positions: { pieces: [{ photos: { length: 40 } }] },
    });
    expect(await packed(undefined)).toBeNull();
    const failing: LineUp = () =>
      Promise.resolve({ kind: "recorded", why: "too few points" });
    expect(await packed(placing(null, failing))).toBeNull();
  });

  // Why this test matters: a splat on corrected positions stands elsewhere than
  // the recorded walk. Its lines must have moved like the photos, by the whole
  // way through the page, and be in the file that is saved.
  it("move the measured lines with them, into the picture and the file", async () => {
    const UP = 0.25;
    const raised: LineUp = async ({ job }, hooks) => {
      const photos = job.photos.map((p) => {
        const [x, y, z] = p.pose.position;
        return { ...p, pose: { ...p.pose, position: [x, y + UP, z] as const } };
      });
      return lineUp({ job: { ...job, photos } } as never, hooks);
    };
    const from = [1, 1, -3] as const;
    const to = [2.87, 1, -3] as const;
    const moreActions = measuredLine(from, to, 1_700_000_005_000);
    const { file } = await buildSyntheticRecording({ frames: 40, moreActions });
    const heights = async (place: LiveRunDeps["place"]) => {
      const measure = vi.fn<LiveView["measure"]>();
      const b = bed({
        ...(place === undefined ? {} : { place }),
        makeView: () => ({
          ...{ begin() {}, home() {}, repaint() {}, dispose() {}, measure },
          show: () => Promise.resolve(),
        }),
      });
      await b.run.open(file);
      b.say({ type: "step", step: 3000, from: 0, until: 8000 });
      b.say(ENDED);
      const zip = await b.run.pack();
      const text = await withZipBlobDirectory(zip!, async (dir) =>
        (await dir.read("splat-package.json")).text(),
      );
      const { stretches } = JSON.parse(text) as PackageManifest;
      const [line] = measure.mock.lastCall![0];
      expect(stretches[0]?.measurements).toEqual([line]);
      expect(line!.segments[0]!.lengthM).toBeCloseTo(1.87, 3);
      return line!.points.map((p) => p.position[1]);
    };
    for (const y of await heights(undefined)) expect(y).toBeCloseTo(1, 4);
    for (const y of await heights(placing(null, raised)))
      expect(y).toBeCloseTo(1 + UP, 4);
  });

  async function openedToTheEnd(place: LiveRunDeps["place"]) {
    const b = bed(place === undefined ? {} : { place });
    const { file } = await buildSyntheticRecording({ frames: 40 });
    await b.run.open(file);
    b.say({ type: "step", step: 3000, from: 0, until: 8000 });
    b.say(ENDED);
    return b;
  }
});

async function inAr() {
  let ms = 0;
  const b = bed({ switches: liveSwitches("?beside=ar"), now: () => ms });
  const { file } = await buildSyntheticRecording({ frames: 6 });
  await b.run.open(file);
  b.say({ type: "step", step: 1, from: 0, until: 8000 });
  b.say({ type: "splat", step: 1, ply: new Blob(), carry: CARRY });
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
  b.say({ type: "step", step: 11, from: 0, until: 8000 });
  b.tick(97000);
  b.leave();
  await b.finished;
  expect(b.store.getState().ar.results).toMatchObject([
    { pictures: 0 },
    { pictures: 2, steps: 10, stepsPerS: 5 },
  ]);
  expect(b.lines.join()).toContain("ended early");
});

// Why this test matters: behind the camera nothing can be drawn, so the
// newest splat was never seen. After a failure it is shown and can be saved.
it("shows and keeps the newest splat after a failure in AR, once the camera is gone", async () => {
  const b = await inAr();
  await settled();
  b.say({ type: "splat", step: 3500, ply: new Blob(["later"]), carry: CARRY });
  const before = b.shown.length;
  b.say({ type: "failed", say: "The card gave up." });
  expect(b.close).toHaveBeenCalledOnce();
  await b.finished;
  expect(b.shown).toHaveLength(before + 1);
  expect(await savedSplat(b.run)).toBe("spz of later");
  expect(b.store.getState().ar.status).toBe("done");
});

// Why this test matters: a suspended page cannot finish a draw to release the worker.
it("acknowledges outstanding and new splats once, and draws only the latest on exit", async () => {
  const b = await inAr();
  expect(b.sent.filter((t) => t === "shown")).toHaveLength(1);
  const ply = new Blob(["new"]);
  b.say({ type: "splat", step: 3500, ply, carry: CARRY });
  expect(b.sent.filter((t) => t === "shown")).toHaveLength(2);
  expect(b.shown).toHaveLength(1);
  b.leave();
  await b.finished;
  expect(b.shown).toHaveLength(2);
  expect(b.shown.at(-1)).toBe(ply);
  expect(b.sent.filter((t) => t === "shown")).toHaveLength(2);
});
