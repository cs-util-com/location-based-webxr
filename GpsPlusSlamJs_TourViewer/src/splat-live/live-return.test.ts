/**
 * Why these tests matter: a run is a quarter of an hour of a phone's work.
 * Here the page's whole way is walked on a storage that works as the real one
 * does: a run is trained, the page dies, and the next visit has to bring back
 * the splat, go on without the recording, and save the same file.
 */
import { configureStore } from "@reduxjs/toolkit";
import { describe, expect, it, vi } from "vitest";

import { createRunLog } from "../splat-trainer/run-log.js";
import { readSplatInputs } from "../splat-trainer/recording-reader.js";
import type { GpuProbe } from "../splat-trainer/trainer-adapter.js";
import { TRAINER_DEFAULTS } from "../splat-trainer/trainer-defaults.js";
import { windowPlanner } from "../splat-trainer/window-plan.js";
import { keptBed } from "../test-support/kept-stretches-bed.js";
import { idle, LIVE_DIR } from "../test-support/live-run-bed.js";
import { buildSyntheticRecording } from "../test-support/synthetic-recording.js";
import { withZipBlobDirectory } from "../zip-blob.js";
import { createLiveRun, type LiveWorker } from "./live-run.js";
import { liveActions as A, liveReducer } from "./live-slice.js";
import { liveSwitches } from "./live-switches.js";
import type { FromLive, RunCarry, ToLive } from "./live-trainer.js";
import { createRunKeeper } from "./run-keeper.js";

interface Visit {
  readonly search?: string;
  readonly gpu?: GpuProbe;
  /** The view cannot show anything. */
  readonly blind?: boolean;
  /** Pieces the walk is planned in: its one piece so many times. */
  readonly pieces?: number;
}

/** One visit to the page in `bed`'s browser. */
function visit(
  bed: ReturnType<typeof keptBed>,
  {
    search = "",
    gpu = { kind: "ready" },
    blind = false,
    pieces = 1,
  }: Visit = {},
) {
  const tab = bed.tab();
  const store = configureStore({ reducer: liveReducer });
  const log = createRunLog({ storage: null, now: () => 0 });
  const sent: ToLive[] = [];
  const shown: Blob[] = [];
  const disposed = vi.fn();
  const read = vi.fn((file: Blob) => readSplatInputs(file));
  let worker: LiveWorker | null = null;
  const run = createLiveRun({
    ...{ store, log, read, switches: liveSwitches(search) },
    ...{ settings: TRAINER_DEFAULTS, now: () => 0 },
    plan: (input) =>
      windowPlanner()(input).flatMap((w) => Array<typeof w>(pieces).fill(w)),
    spawn: () =>
      (worker = {
        postMessage: (m) => void sent.push(m),
        ...{ terminate() {}, onmessage: null, onerror: null },
      }),
    probe: () => Promise.resolve(gpu),
    takeIn: (file) => Promise.resolve(file),
    readPhotos: (_, entries) =>
      Promise.resolve(entries.map((e) => new Blob([`photo ${e}`]))),
    line: () => [[{ atM: 0, position: [0, 0, 0], look: [0, 0, -1] }]],
    decode: () => Promise.resolve({ close() {} } as ImageBitmap),
    makeView: () => ({
      ...{ begin() {}, home() {}, repaint() {}, dispose: disposed },
      show: (ply) => {
        shown.push(ply);
        return blind
          ? Promise.reject(new Error("no memory"))
          : Promise.resolve();
      },
    }),
    keeper: createRunKeeper({
      ...{ nav: tab.nav, now: () => 0, log: (line) => void log.line(line) },
      logText: () => log.text(),
      onKept: (kept) => void store.dispatch(A.keptChanged(kept)),
    }),
    toSpz: () => Promise.reject(new Error("not here")),
    forEditor: (ply) => Promise.resolve(ply),
  });
  const say = (data: FromLive): void => worker?.onmessage?.({ data });
  const types = () => sent.map((m) => m.type);
  return {
    ...{ tab, store, log, sent, types, shown, disposed, read, run },
    phase: () => store.getState().phase,
    opened: () => sent.find((m) => m.type === "open"),
    async open(name: string) {
      const { file } = await buildSyntheticRecording({ frames: 6 });
      await run.open(new File([file], name));
      await idle();
    },
    async splat(step: number, carry: RunCarry = CARRY) {
      say({ type: "step", step, from: 0, until: 8000 });
      const ply = new Blob([`splat ${String(step)}`]);
      say({ type: "splat", step, ply, carry });
      await idle();
    },
    async end(step: number) {
      say({
        ...{ type: "ended", ply: new Blob([`splat ${String(step)}`]) },
        ...{ carry: CARRY, result: { ...RESULT, step } },
      });
      await idle();
    },
    say,
    /** The page is gone, as when the browser kills it. */
    async dies() {
      await idle();
      tab.die();
    },
  };
}
const CARRY: RunCarry = { radius: 3, lastRefine: 0 };
const RESULT = {
  ...{ step: 8000, splats: 9, heldOutDb: 21, atCameraDb: 25, photosUsed: 5 },
  speed: { steps: 1, s: 1, restedS: 0 },
};
const settled = async <T extends { run: unknown }>(v: T): Promise<T> => {
  await idle();
  return v;
};

/** Every entry of a saved file but the log, as text. */
async function saved(v: ReturnType<typeof visit>) {
  const zip = await v.run.pack();
  if (zip === null) throw new Error("nothing to save");
  return withZipBlobDirectory(zip, async (dir) => {
    const read = async (path: string) => (await dir.read(path)).text();
    return {
      manifest: await read("splat-package.json"),
      poses: await read("poses.json"),
      splat: await read("stretches/01.ply"),
      log: await read("run-log.txt"),
    };
  });
}

/** A browser in which a run died after its splat of step 3000. */
async function died() {
  const bed = keptBed(LIVE_DIR);
  const first = await settled(visit(bed));
  await first.open("walk.zip");
  await first.splat(500);
  await first.splat(3000, { radius: 3, lastRefine: 2503 });
  first.run.hidden();
  await first.dies();
  return { bed, first };
}

describe("a run after the page died", () => {
  // Why this test matters: this is the whole promise in one walk.
  it("goes on without the recording, and saves what a run in one go does", async () => {
    const { bed, first } = await died();
    const back = await settled(visit(bed));
    expect(back.phase()).toBe("returned");
    expect(await back.shown[0]?.text()).toBe("splat 3000");
    // The card may be what the page died of: nothing starts on it by itself.
    expect(back.sent).toEqual([]);

    await back.run.resume();
    expect(back.types()).toEqual(["open"]);
    const [was, now] = [first.opened(), back.opened()];
    if (was?.type !== "open" || now?.type !== "open") throw new Error("no job");
    const photos = was.job.photos.map((p) => ({ ...p, depth: [] }));
    expect(now.setup).toEqual(was.setup);
    expect(now.job).toEqual(
      JSON.parse(JSON.stringify({ ...was.job, photos })) as unknown,
    );
    expect(await Promise.all(now.photos.map((p) => p.text()))).toEqual(
      await Promise.all(was.photos.map((p) => p.text())),
    );
    expect(now.resume).toMatchObject({
      step: 3000,
      radius: 3,
      lastRefine: 2503,
    });
    expect(await now.resume?.ply.text()).toBe("splat 3000");

    await back.splat(3500);
    await back.end(8000);
    expect(back.read).not.toHaveBeenCalled();
    expect(back.run.name()).toBe("walk.zip");
    const whole = await settled(visit(keptBed(LIVE_DIR)));
    await whole.open("walk.zip");
    await whole.splat(3000);
    await whole.end(8000);
    const [one, two] = [await saved(whole), await saved(back)];
    expect({ ...two, log: "" }).toEqual({ ...one, log: "" });
    // One log: the first visit's lines, where it came back, and the end.
    expect(two.log).toMatch(
      /pieces.*came back at step 3000, \d{4}-.*the run ended at step 8000/s,
    );
    expect(two.log.match(/pieces/g)).toHaveLength(1);
  });

  // Why this test matters: whoever taps "Good enough" may do so because the
  // calculation killed the page twice. It must not start for a last few steps.
  it("ends at once with Good enough, and comes back as over until it is saved", async () => {
    const { bed } = await died();
    const back = await settled(visit(bed));
    back.run.goodEnough();
    expect(back.phase()).toBe("ended");
    expect(back.sent).toEqual([]);
    expect((await saved(back)).splat).toBe("splat 3000");
    await back.dies();

    const again = await settled(visit(bed));
    expect(again.store.getState()).toMatchObject({
      ...{ phase: "ended", back: "over", enough: true },
    });
    again.run.saved();
    await again.dies();
    const last = await settled(visit(bed));
    expect(last.phase()).toBe("start");
    expect(last.shown).toEqual([]);
    expect(await bed.keys()).toEqual([]);
  });

  // Why this test matters: an ended run that was never saved is whole, with its
  // score, and has nothing to go on with.
  it("comes back with its score when it had ended", async () => {
    const bed = keptBed(LIVE_DIR);
    const first = await settled(visit(bed));
    await first.open("walk.zip");
    await first.splat(500);
    await first.end(8000);
    const file = await saved(first);
    await first.dies();
    const back = await settled(visit(bed));
    expect(back.phase()).toBe("ended");
    expect((await saved(back)).manifest).toBe(file.manifest);
  });

  // Why this test matters: what comes back of a long walk must not pass for the
  // whole of it, and the recording is not there any more to be counted.
  it("still knows how many pieces the walk had", async () => {
    const bed = keptBed(LIVE_DIR);
    const first = await settled(visit(bed, { pieces: 3 }));
    await first.open("walk.zip");
    await first.splat(500);
    await first.dies();
    const back = await settled(visit(bed));
    expect(back.phase()).toBe("returned");
    expect(back.store.getState().pieces).toBe(3);
  });

  // Why this test matters: another recording is a third way out, and the first
  // run is only lost once the other one has something to show for itself.
  it("gives way to another recording, but stays until that one has a splat", async () => {
    const { bed } = await died();
    const back = await settled(visit(bed));
    await back.open("other.zip");
    expect(back.disposed).toHaveBeenCalledOnce();
    expect(back.phase()).toBe("preparing");
    expect(back.run.pack()).toBeNull();
    await back.dies();
    const still = await settled(visit(bed));
    expect(still.run.name()).toBe("walk.zip");
    await still.open("other.zip");
    await still.splat(500);
    await still.dies();
    const other = await settled(visit(bed));
    expect(other.run.name()).toBe("other.zip");
  });

  // Why this test matters: right after a crash people open the recording again
  // at once. Chosen before the look has ended, it would replace their splat
  // without a word.
  it("takes no recording until it knows what was left", async () => {
    const { bed } = await died();
    const { file } = await buildSyntheticRecording({ frames: 6 });
    const back = visit(bed);
    await back.run.open(new File([file], "other.zip"));
    await idle();
    expect(back.read).not.toHaveBeenCalled();
    expect(back.phase()).toBe("returned");
  });

  // Why this test matters: the browser may refuse the card after it crashed.
  // The splat in the picture must then still be there to be saved.
  it("can still be saved when the card is gone as it goes on", async () => {
    const { bed } = await died();
    const gpu: GpuProbe = { kind: "no-adapter", detail: "gone" };
    const back = await settled(visit(bed, { gpu }));
    await back.run.resume();
    expect(back.phase()).toBe("failed");
    expect((await saved(back)).splat).toBe("splat 3000");
  });

  // Why this test matters: a splat the view cannot show now may be fine. It
  // must be told of and stay, and the page must be usable without it.
  it("is told of and kept where it cannot be shown", async () => {
    const { bed } = await died();
    const blind = await settled(visit(bed, { blind: true }));
    expect(blind.store.getState()).toMatchObject({
      ...{ phase: "start", earlier: "not-shown" },
    });
    expect(blind.types()).toEqual(["warm"]);
    await blind.dies();
    expect((await settled(visit(bed))).phase()).toBe("returned");
  });

  // Why this test matters: a measurement of AR has no end of its own. A run
  // that came back on a page without it would then never end.
  it("measures AR only where this visit asks for it", async () => {
    const bed = keptBed(LIVE_DIR);
    const first = await settled(visit(bed, { search: "?beside=ar&round=0" }));
    await first.open("walk.zip");
    await first.splat(500);
    await first.dies();
    const back = await settled(visit(bed));
    await back.run.resume();
    const open = back.opened();
    expect(open?.type === "open" && open.setup.switches).toEqual(
      liveSwitches("?round=0"),
    );
  });
});

describe("what is stored while it trains", () => {
  // Why this test matters: these are the moments after which a phone kills a
  // page: put away, held, or out of memory. The minute between two writes must
  // not cost the newest splat then.
  it.each(["paused", "hidden", "failed"] as const)(
    "is the newest splat when it is %s",
    async (how) => {
      const bed = keptBed(LIVE_DIR);
      const v = await settled(visit(bed));
      await v.open("walk.zip");
      await v.splat(500);
      await v.splat(1000);
      if (how === "paused") v.run.pause();
      if (how === "hidden") v.run.hidden();
      if (how === "failed") v.say({ type: "failed", say: "The card gave up." });
      await v.dies();
      const back = await settled(visit(bed));
      expect(back.store.getState().kept?.step).toBe(1000);
    },
  );

  // Why this test matters: a storage that is full must cost the copy and no
  // more, and the person must hear that a crash would now lose the splat.
  it("is nothing where the storage is full, and the run goes on", async () => {
    const v = await settled(visit(keptBed(LIVE_DIR)));
    v.tab.failOf = /./;
    await v.open("walk.zip");
    await v.splat(500);
    expect(v.store.getState()).toMatchObject({
      ...{ phase: "training", unkept: true },
    });
    await v.end(8000);
    expect((await saved(v)).splat).toBe("splat 8000");
    expect(v.log.text()).toMatch(/not stored: .*full/);
  });

  // Why this test matters: "reload to go on from here" is only true once the
  // disk has said so; a reload before that starts from nothing.
  it("is what a reload is promised for, not before", async () => {
    const v = await settled(visit(keptBed(LIVE_DIR)));
    v.tab.holdOf = /^write .*ply$/;
    await v.open("walk.zip");
    await v.splat(500);
    v.say({ type: "failed", say: "The card gave up." });
    await idle();
    expect(v.store.getState()).toMatchObject({ stored: false, unkept: false });
    v.tab.release();
    await idle();
    expect(v.store.getState().stored).toBe(true);
  });

  // Why this test matters: the graphics programs are built early so that the
  // first look comes sooner; asking the storage first must not end that.
  it("does not keep the card from being made ready when there is nothing", async () => {
    const v = await settled(visit(keptBed(LIVE_DIR)));
    expect(v.types()).toEqual(["warm"]);
  });
});
