/**
 * Why these tests matter: a long walk is an hour of a phone's work, done by
 * itself while nobody looks. Each piece must have its turn once, one trainer at
 * a time; whatever goes wrong with one must cost that one alone; and what is
 * finished must be there to be saved, after a crash too.
 */
import { describe, expect, it, vi } from "vitest";

import type { PlacePiece } from "../splat-trainer/piece-positions.js";
import { keptBed } from "../test-support/kept-run-bed.js";
import { measuredLine } from "../test-support/measured-line.js";
import { buildSyntheticRecording } from "../test-support/synthetic-recording.js";
import { idle, LIVE_DIR } from "../test-support/live-run-bed.js";
import {
  type LiveVisit,
  saved,
  settled,
  STEPS,
  visit,
  type Visit,
} from "../test-support/live-visit-bed.js";
import type { PackageManifest } from "../splat-view/splat-package-format.js";
import { withZipBlobDirectory } from "../zip-blob.js";
import { controlOf } from "./live-control.js";
import { liveActions as A, progressOf } from "./live-slice.js";
import { wordsOf } from "./live-words.js";
import type { Pace } from "./walk-time.js";

const recorded: PlacePiece = () => Promise.resolve({ kind: "recorded" });

/** A walk of three pieces, read, with its question open. */
async function asked(over: Visit = {}, bed = keptBed(LIVE_DIR)) {
  const v = await settled(visit(bed, over));
  await v.open("walk.zip", 48);
  return { ...v, bed };
}
async function all(over: Visit = {}, bed = keptBed(LIVE_DIR)) {
  const v = await asked(over, bed);
  v.run.choose("all");
  await idle();
  return v;
}
/** The piece in progress is trained to its end, with a splat of its own. */
async function trained(v: LiveVisit): Promise<void> {
  const { piece } = v.store.getState();
  await v.splat(500);
  await v.end(STEPS, `piece ${String(piece)}`);
}
const state = (v: LiveVisit) => v.store.getState();
const ALL = {
  "stretches/01.ply": "piece 1",
  "stretches/02.ply": "piece 2",
  "stretches/03.ply": "piece 3",
};

describe("before the minutes start", () => {
  // Why this test matters: an hour of a phone's battery is asked for. Until the
  // person said so nothing may calculate, and the picture must already show
  // that the recording is the right one.
  it("asks how much of a long walk is made, and calculates nothing", async () => {
    const place = vi.fn(recorded);
    const v = await asked({ place });
    expect(v.phase()).toBe("asking");
    expect(v.types()).toEqual(["warm"]);
    expect(place).not.toHaveBeenCalled();
    expect(v.stood).toHaveLength(1);
    expect(state(v)).toMatchObject({ pieces: 3, shows: "photo" });
    expect(await v.bed.keys()).toEqual([]);
    expect(controlOf(state(v))).toMatchObject({
      ...{ main: { does: "all", text: "Make all" } },
      second: { does: "first", text: "Only the first" },
    });
    expect(wordsOf(state(v)).head).toMatch(
      /^This walk makes 3\u00a0splats, about \d+ minutes$/,
    );
  });

  // Why this test matters: most walks have one piece, and a question there is a
  // tap for nothing.
  it("asks nothing of a walk of one piece", async () => {
    const v = await settled(visit(keptBed(LIVE_DIR)));
    await v.open("walk.zip");
    expect(v.phase()).toBe("preparing");
    expect(v.opens()).toHaveLength(1);
  });

  // Why this test matters: "Only the first" is a promise that it ends there,
  // and its file must not list holes nobody asked to fill.
  it("makes only the first where that was chosen", async () => {
    const v = await asked();
    v.run.choose("first");
    await idle();
    await trained(v);
    expect(v.phase()).toBe("ended");
    expect(v.opens()).toHaveLength(1);
    const file = await saved(v);
    expect(file.splats).toEqual({ "stretches/01.ply": "piece 1" });
    expect(file.stretches).toHaveLength(1);
    expect(wordsOf(state(v)).line).toMatch(/first part of your walk/);
  });
});

describe("the pieces of a walk", () => {
  // Why this test matters: a saved splat can be looked at meanwhile, which takes
  // the picture. The lines must be there again after it, and while the photos of
  // the next piece are lined up, minutes long, not those of the one before.
  it("have their lines again once the picture is given back", async () => {
    let wait = false;
    const place: PlacePiece = () =>
      wait ? new Promise(() => {}) : Promise.resolve({ kind: "recorded" });
    const moreActions = measuredLine([1, 1, -3], [2, 1, -3], 1_700_000_002_000);
    const { file } = await buildSyntheticRecording({ frames: 48, moreActions });
    const v = await settled(visit(keptBed(LIVE_DIR), { place }));
    await v.run.open(new File([file], "walk.zip"));
    v.run.choose("all");
    await idle();
    const again = async () => {
      v.measure.mockClear();
      v.run.stepAside();
      await v.run.comeForward();
      return v.measure.mock.calls.map(([lines]) => lines.length);
    };
    expect(await again()).toEqual([1]);
    wait = true;
    await trained(v);
    expect(v.stood).toHaveLength(3);
    expect(await again()).toEqual([]);
  });

  // Why this test matters: a line belongs to the one splat that shows its place.
  // In the picture of another piece it would hang in the air, and after a crash
  // the file must still have it.
  it("show and keep the lines measured in each, also after a crash", async () => {
    const at = (second: number) => 1_700_000_000_000 + second * 1000;
    const { file } = await buildSyntheticRecording({
      frames: 48,
      moreActions: [
        ...measuredLine([1, 1, -3], [2, 1, -3], at(2)),
        ...measuredLine([22, 1, -3], [24, 1, -3], at(45)),
      ],
    });
    const bed = keptBed(LIVE_DIR);
    const v = await settled(visit(bed));
    await v.run.open(new File([file], "walk.zip"));
    v.run.choose("all");
    await idle();
    const shown = (of: LiveVisit) =>
      of.measure.mock.lastCall?.[0].map((m) => m.segments[0]?.lengthM ?? 0);
    expect(shown(v)).toEqual([expect.closeTo(1, 3)]);
    await trained(v);
    expect(shown(v)).toEqual([]);
    await trained(v);
    expect(shown(v)).toEqual([expect.closeTo(2, 3)]);
    await v.splat(500);
    v.run.hidden();
    await v.dies();

    const back = await settled(visit(bed));
    expect(shown(back)).toEqual([expect.closeTo(2, 3)]);
    await back.run.resume();
    await back.end(STEPS);
    const { manifest } = await saved(back);
    const { stretches } = JSON.parse(manifest) as PackageManifest;
    expect(stretches.map((s) => s.measurements?.length)).toEqual([
      ...[1, undefined, 1],
    ]);
  });

  // Why this test matters: this is the whole promise. Each piece has its own
  // whole plan, photos and positions, two trainers never share the card, and
  // one file has it all.
  it("are made one after the other, by themselves, and saved in one file", async () => {
    const place = vi.fn(recorded);
    const v = await all({ place });
    for (const piece of [1, 2, 3]) {
      expect(state(v)).toMatchObject({ piece, phase: "preparing", step: 0 });
      expect(v.opens()).toHaveLength(piece);
      expect(place).toHaveBeenCalledTimes(piece);
      expect(v.stood).toHaveLength(piece);
      await trained(v);
    }
    expect(v.phase()).toBe("ended");
    expect(v.workers).toMatchObject({ most: 1, now: 0, made: 3 });
    const jobs = v.opens().map((m) => (m.type === "open" ? m : null));
    for (const m of jobs) {
      expect(m?.job.maxIters).toBe(STEPS);
      expect(m?.photos).toHaveLength(m?.job.photos.length ?? 0);
    }
    const firsts = jobs.map((m) => m?.job.photos[0]?.name);
    expect(new Set(firsts).size).toBe(3);
    const { splats, stretches, poses } = await saved(v);
    expect(splats).toEqual(ALL);
    expect(stretches).toMatchObject([
      { number: 1, fromM: 0, verdict: "good" },
      { number: 2, fromM: 8, verdict: "good" },
      { number: 3, fromM: 16, verdict: "good" },
    ]);
    const { photos } = JSON.parse(poses) as { photos: { stretch: number }[] };
    expect(new Set(photos.map((p) => p.stretch))).toEqual(new Set([1, 2, 3]));
    v.run.saved();
    await idle();
    expect(await v.bed.keys()).toEqual([]);
  });

  // Why this test matters: a trainer that was let go can still have a word on
  // its way. Taken for the next piece's it would end that one at once.
  it("take no word of a worker that was let go", async () => {
    const v = await all();
    await trained(v);
    expect(state(v)).toMatchObject({ piece: 2, finished: [1] });
    const [first, second] = v.voices;
    const late = { type: "stage", stage: "photos", done: 1 } as const;
    first?.onmessage?.({ data: { type: "failed", say: "Too late." } });
    first?.onerror?.({ message: "too late" });
    first?.onmessage?.({ data: late });
    expect(state(v)).toMatchObject({ piece: 2, leftOut: [], stageDone: 0 });
    second?.onmessage?.({ data: late });
    expect(state(v).stageDone).toBe(1);
  });

  // Why this test matters: one card trains and draws. A new trainer that is not
  // told of the finger on the picture would make it stutter.
  it("begin at rest while the view is moved", async () => {
    let move: (moving: boolean) => void = () => {};
    const v = await all({ onMoving: (f) => (move = f) });
    await v.splat(500);
    move(true);
    await v.end(STEPS, "piece 1");
    expect(v.types().slice(-2)).toEqual(["open", "moving"]);
  });

  // Why this test matters: the graphics programs are built before anything is
  // asked, and that can fail while nobody trains. The first piece is not at
  // fault, and a dead worker would keep it waiting for ever.
  it("get a new worker where the early one stopped before its turn", async () => {
    const v = await asked();
    v.say({ type: "failed", say: "The card stopped." });
    expect(v.phase()).toBe("asking");
    v.run.choose("all");
    await idle();
    expect(state(v)).toMatchObject({ piece: 1, leftOut: [] });
    expect(v.workers).toMatchObject({ made: 2, most: 1 });
    expect(v.opens()).toHaveLength(1);
  });

  // Why this test matters: "Good enough" is said of what is in the picture. The
  // rest of the walk is still wanted.
  it("go on with the next after Good enough", async () => {
    const v = await all();
    await v.splat(3000);
    v.run.pause();
    expect(controlOf(state(v))?.second).toMatchObject({
      ...{ text: "Good enough", note: "then comes splat 2" },
    });
    v.run.goodEnough();
    expect(v.types().at(-1)).toBe("finish");
    await v.end(3300, "piece 1");
    expect(state(v)).toMatchObject({ piece: 2, phase: "preparing" });
    await trained(v);
    await v.splat(500);
    v.run.pause();
    expect(controlOf(state(v))?.second?.note).toBe("ends it here");
    v.run.goodEnough();
    await v.end(800, "piece 3");
    expect(v.phase()).toBe("ended");
    expect((await saved(v)).splats).toEqual(ALL);
  });

  // Why this test matters: a piece can end by itself just as somebody presses
  // Pause. Whoever paused wants the phone to rest; the next piece must wait.
  it("wait between two where it is paused, and go on with Continue", async () => {
    const v = await all();
    await v.splat(500);
    v.run.pause();
    await v.end(STEPS, "piece 1");
    expect(state(v)).toMatchObject({ phase: "paused", between: true });
    expect(v.opens()).toHaveLength(1);
    expect(controlOf(state(v))?.second).toBeNull();
    v.run.goOn();
    await idle();
    expect(state(v)).toMatchObject({ phase: "preparing", piece: 2 });
    expect(v.opens()).toHaveLength(2);
  });
});

describe("Save now", () => {
  // Why this test matters: somebody has to leave after two of three. The file
  // must hold what is finished, and saving must not end the run, nor delete
  // what a crash would still need.
  it("gives what is finished from the pause, and the run goes on", async () => {
    const v = await all();
    await trained(v);
    await v.splat(500);
    expect(v.run.pack()).toBeNull();
    v.run.pause();
    const file = await saved(v);
    expect(file.splats).toEqual({ "stretches/01.ply": "piece 1" });
    expect(file.stretches.map((s) => s.reasons)).toEqual([
      [],
      ["it was not trained yet"],
      ["it was not trained yet"],
    ]);
    const stored = await v.bed.keys();
    v.run.saved();
    await idle();
    expect(await v.bed.keys()).toEqual(stored);
    v.run.goOn();
    expect(v.phase()).toBe("training");
    await v.end(STEPS, "piece 2");
    await trained(v);
    expect((await saved(v)).splats).toEqual(ALL);
  });
});

describe("a piece that gives no splat", () => {
  // Why this test matters: out of memory at one place says nothing about the
  // others. An hour's work must not end at the first of them, and the hole must
  // be told of: on the card, and in the file.
  it.each([1, 2, 3])("is left out, and the others go on (%i)", async (bad) => {
    const v = await all();
    for (const piece of [1, 2, 3]) {
      if (piece !== bad) {
        await trained(v);
        continue;
      }
      await vi.waitFor(() => expect(v.opens()).toHaveLength(piece));
      v.say({ type: "failed", say: "Memory ran out." });
      await idle();
    }
    expect(state(v)).toMatchObject({ phase: "ended", leftOut: [bad] });
    expect(v.workers).toMatchObject({ most: 1, now: 0 });
    const { head, line } = wordsOf(state(v));
    expect(head).toBe("2 of 3 splats are ready");
    expect(line).toContain(`Splat ${String(bad)} could not be made`);
    const { splats, stretches } = await saved(v);
    expect(Object.keys(splats)).toHaveLength(2);
    expect(stretches[bad - 1]).toMatchObject({
      ...{ splat: null, reasons: ["Memory ran out."] },
    });
    // It must not come back as one that can go on.
    await v.dies();
    const back = await settled(visit(v.bed));
    expect(state(back)).toMatchObject({ phase: "ended", back: "over" });
    expect(state(back).leftOut).toEqual([bad]);
  });

  // Why this test matters: ten minutes of work that somebody just looked at
  // must not go because the last two could not be done, here or on the disk.
  it("ends with the splat it had, and the others go on", async () => {
    const v = await all();
    await trained(v);
    await v.splat(3000);
    v.say({ type: "failed", say: "Memory ran out." });
    await idle();
    expect(state(v)).toMatchObject({ piece: 3, finished: [1, 2], leftOut: [] });
    await v.dies();
    const back = await settled(visit(v.bed));
    expect(state(back)).toMatchObject({ between: true, finished: [1, 2] });
    await back.run.resume();
    // The splat before it is none of this one, which had none to show.
    await vi.waitFor(() => expect(back.opens()).toHaveLength(1));
    back.say({ type: "failed", say: "Memory ran out." });
    await idle();
    expect(state(back)).toMatchObject({ phase: "ended", leftOut: [3] });
    expect((await saved(back)).splats).toEqual({
      "stretches/01.ply": "piece 1",
      "stretches/02.ply": "splat 3000",
    });
  });

  // Why this test matters: an hour after the page came the phone can be without
  // a net, or the browser without a card. Taken as the fault of the piece whose
  // turn it is, that would write off all that wait and delete the recording.
  it.each<[string, (v: LiveVisit) => void]>([
    ["trainer's script", (v) => v.voices.at(-1)?.onerror?.({ message: "" })],
    [
      "card",
      (v) => v.say({ type: "failed", say: "The card is gone.", card: true }),
    ],
  ])("stops the run where the %s is gone, to go on later", async (_, gone) => {
    const v = await all();
    await trained(v);
    gone(v);
    await idle();
    expect(state(v)).toMatchObject({ phase: "failed", leftOut: [] });
    expect(wordsOf(state(v)).line).toMatch(/reload the page to go on/);
    // Saved first, as whoever is careful does: the way on stays.
    expect((await saved(v)).splats).toEqual({ "stretches/01.ply": "piece 1" });
    v.store.dispatch(A.saveChanged("saving"));
    v.run.saved();
    v.store.dispatch(A.saveChanged("saved"));
    expect(wordsOf(state(v)).line).toMatch(/go on with the rest/);
    await v.dies();
    const back = await settled(visit(v.bed));
    expect(state(back)).toMatchObject({ phase: "returned", finished: [1] });
    await back.run.resume();
    await trained(back);
    await trained(back);
    expect((await saved(back)).splats).toEqual(ALL);
    back.run.saved();
    await idle();
    expect(await v.bed.keys()).toEqual([]);
  });

  // Why this test matters: one piece can take the card down each time. It must
  // not bar the way to the others for ever.
  it("is left out once it stopped the run again and again", async () => {
    let v = await all();
    const { bed } = v;
    const gone = { type: "failed", say: "Gone.", card: true } as const;
    await trained(v);
    v.say(gone);
    for (const phase of ["failed", "preparing"]) {
      await v.dies();
      v = { ...(await settled(visit(bed))), bed };
      await v.run.resume();
      await vi.waitFor(() => expect(v.opens()).toHaveLength(1));
      v.say(gone);
      await idle();
      expect(v.phase()).toBe(phase);
    }
    expect(state(v)).toMatchObject({ piece: 3, leftOut: [2] });
  });

  // Why this test matters: a piece can fail before it reaches the trainer.
  it("is left out too where its photos cannot be read", async () => {
    let reads = 0;
    const v = await all({
      readPhotos: (_, entries) =>
        // The first picture, piece 1, then the first picture of piece 2.
        ++reads === 3
          ? Promise.reject(new Error("bad zip"))
          : Promise.resolve(entries.map((e) => new Blob([e]))),
    });
    await trained(v);
    expect(state(v)).toMatchObject({ piece: 3, leftOut: [2], finished: [1] });
  });

  // Why this test matters: the storage hears of a run only once a piece trains.
  // One that was left out before that must still be known after a crash, or it
  // would be tried again without a word.
  it("is remembered though it failed before anything was stored", async () => {
    let reads = 0;
    const v = await all({
      readPhotos: (_, entries) =>
        ++reads === 2
          ? Promise.reject(new Error("bad zip"))
          : Promise.resolve(entries.map((e) => new Blob([e]))),
    });
    expect(state(v)).toMatchObject({ piece: 2, leftOut: [1] });
    await v.splat(500);
    await v.dies();
    const back = await settled(visit(v.bed));
    expect(state(back)).toMatchObject({ piece: 2, leftOut: [1] });
  });

  // Why this test matters: where nothing at all came out there is no file to
  // offer, only the reason.
  it("is a run that failed where all of them give none", async () => {
    const v = await all();
    for (let i = 1; i <= 3; i++) {
      await vi.waitFor(() => expect(v.opens()).toHaveLength(i));
      v.say({ type: "failed", say: "Memory ran out." });
      await idle();
    }
    expect(state(v)).toMatchObject({
      ...{ phase: "failed", failure: "Memory ran out." },
    });
    expect(controlOf(state(v))).toBeNull();
    expect(v.run.pack()).toBeNull();
    await v.dies();
    expect((await settled(visit(v.bed))).phase()).toBe("start");
    expect(await v.bed.keys()).toEqual([]);
  });

  // Why this test matters: the picture's memory is gone for all pieces. What is
  // finished must still be there to be saved, with the splat that was shown.
  it("ends the run where the picture is lost, with all there is to save", async () => {
    const v = await all();
    await trained(v);
    await v.splat(500);
    v.run.pictureLost();
    await idle();
    expect(v.phase()).toBe("failed");
    expect(v.opens()).toHaveLength(2);
    expect(wordsOf(state(v)).line).toMatch(/reload the page to go on/);
    expect((await saved(v)).splats).toEqual({
      "stretches/01.ply": "piece 1",
      "stretches/02.ply": "splat 500",
    });
    v.run.saved();
    await v.dies();
    const back = await settled(visit(v.bed));
    expect(state(back)).toMatchObject({ phase: "returned", piece: 2 });
  });
});

describe("a long walk after the page died", () => {
  // Why this test matters: this is the hour that must not be lost. The finished
  // pieces are there, the one that ran goes on, the rest is made from the
  // stored recording, and the file is that of a run in one go.
  it("goes on where it was, and saves what a run in one go does", async () => {
    const v = await all();
    await trained(v);
    await v.splat(500);
    await v.splat(3000);
    v.run.hidden();
    await v.dies();

    const back = await settled(visit(v.bed));
    expect(state(back)).toMatchObject({
      ...{ phase: "returned", goal: 3, piece: 2, finished: [1] },
      ...{ step: 3000, pieces: 3 },
    });
    expect(back.sent).toEqual([]);
    expect(await back.shown[0]?.text()).toBe("splat 3000");
    await back.run.resume();
    await idle();
    expect(back.opened()).toMatchObject({ resume: { step: 3000 } });
    expect(back.read).not.toHaveBeenCalled();
    await back.end(STEPS, "piece 2");
    expect(state(back)).toMatchObject({ phase: "preparing", piece: 3 });
    expect(back.read).toHaveBeenCalledOnce();
    await trained(back);

    const whole = await all();
    for (let i = 0; i < 3; i++) await trained(whole);
    const [one, two] = [await saved(whole), await saved(back)];
    expect({ ...two, log: "" }).toEqual({ ...one, log: "" });
    const third = (w: LiveVisit) => w.opens().at(-1);
    expect(JSON.stringify(third(back))).toBe(JSON.stringify(third(whole)));
    expect(back.run.name()).toBe("walk.zip");
    back.run.saved();
    await idle();
    expect(await v.bed.keys()).toEqual([]);
  });

  // Why this test matters: lining up the photos takes minutes, and a phone can
  // die there too. The next piece then has no splat to come back to.
  it("comes back between two pieces, and goes on with the next", async () => {
    const v = await all();
    await trained(v);
    await v.dies();
    const back = await settled(visit(v.bed));
    expect(state(back)).toMatchObject({
      ...{ phase: "returned", between: true, finished: [1] },
    });
    expect(controlOf(state(back))?.main).toMatchObject({ does: "go-on" });
    expect((await saved(back)).splats).toEqual({
      "stretches/01.ply": "piece 1",
    });
    await back.run.resume();
    await idle();
    expect(state(back)).toMatchObject({ phase: "preparing", piece: 2 });
    expect(back.opened()).not.toHaveProperty("resume");
    await trained(back);
    await trained(back);
    expect((await saved(back)).splats).toEqual(ALL);
  });

  // Why this test matters: whoever takes what is there of the piece that kept
  // killing the page still wants the rest of the walk.
  it("takes a piece as it is with Good enough, and goes on with the next", async () => {
    const v = await all();
    await v.splat(3000);
    await v.dies();
    const back = await settled(visit(v.bed));
    back.run.goodEnough();
    await idle();
    expect(state(back)).toMatchObject({
      ...{ phase: "preparing", piece: 2, finished: [1] },
    });
    await vi.waitFor(() => expect(back.types()).toEqual(["open"]));
    await back.dies();
    const again = await settled(visit(v.bed));
    expect(state(again)).toMatchObject({ between: true, finished: [1] });
    expect((await saved(again)).splats).toEqual({
      "stretches/01.ply": "splat 3000",
    });
  });

  // Why this test matters: without room for the recording the pieces that were
  // not begun cannot be made. The page must say so instead of failing at each.
  it("ends with what was begun where the recording was not stored", async () => {
    const v = await asked();
    v.tab.failOf = /zip$/;
    v.run.choose("all");
    await idle();
    await v.splat(3000);
    await v.dies();
    const back = await settled(visit(v.bed));
    expect(state(back)).toMatchObject({ phase: "returned", leftOut: [2, 3] });
    await back.run.resume();
    await back.end(STEPS, "piece 1");
    expect(back.phase()).toBe("ended");
    expect(wordsOf(state(back))).toMatchObject({
      ...{ head: "1 of 3 splats is ready" },
      line: expect.stringMatching(/Splats 2 and 3 could not be made/),
    });
  });

  // Why this test matters: on a nearly full storage two pieces can come back
  // unfinished. The second one's splat is not in the picture at first; taken for
  // a piece without any, it would be deleted when its trainer fails early.
  it("keeps the splat of a second unfinished piece whose trainer fails", async () => {
    const v = await all();
    await v.splat(500);
    v.tab.failOf = /^write .*ply$/;
    await v.end(STEPS, "piece 1");
    // Piece 1 is tried again first and still does not fit; piece 2 does.
    let tries = 0;
    v.tab.failOf = Object.assign(/ply$/, {
      test: (text: string) => /^write .*ply$/.test(text) && ++tries === 1,
    });
    await v.splat(700);
    await v.dies();
    const back = await settled(visit(v.bed));
    expect(state(back)).toMatchObject({ piece: 1, finished: [] });
    await back.run.resume();
    await back.end(STEPS, "piece 1");
    await vi.waitFor(() => expect(back.opens()).toHaveLength(2));
    expect(state(back)).toMatchObject({ piece: 2, kept: { step: 700 } });
    back.say({ type: "failed", say: "Memory ran out." });
    await idle();
    expect(state(back).finished).toEqual([1, 2]);
    expect((await saved(back)).splats).toEqual({
      "stretches/01.ply": "piece 1",
      "stretches/02.ply": "splat 700",
    });
  });

  // Why this test matters: the reader tells a disk that does not answer as a
  // refused file. It could read this one before, so nothing is wrong with the
  // pieces: given up one by one, they would be gone with the recording.
  it("keeps the pieces that wait when the stored recording is refused", async () => {
    const v = await all();
    await trained(v);
    await v.dies();
    const back = await settled(visit(v.bed));
    vi.mocked(back.read).mockResolvedValue({
      kind: "refused",
      reason: "No answer.",
    });
    await back.run.resume();
    await vi.waitFor(() => expect(back.phase()).toBe("failed"));
    expect(state(back)).toMatchObject({ finished: [1], leftOut: [] });
    await back.dies();
    const again = await settled(visit(v.bed));
    expect(state(again)).toMatchObject({ between: true, leftOut: [] });
    await again.run.resume();
    await trained(again);
    await trained(again);
    expect((await saved(again)).splats).toEqual(ALL);
  });

  // Why this test matters: a page that cuts walks in another way by now would
  // make pieces that overlap the finished ones, or leave a gap between them.
  it("makes no piece that would not fit the finished ones", async () => {
    const v = await all();
    await trained(v);
    await v.dies();
    const back = await settled(visit(v.bed, { windowM: 6 }));
    await back.run.resume();
    await vi.waitFor(() => expect(back.phase()).toBe("ended"));
    expect(state(back)).toMatchObject({ finished: [1], leftOut: [2, 3] });
    expect(back.opens()).toEqual([]);
    const file = await saved(back);
    expect(file.stretches[1]?.reasons.join()).toMatch(/another way/);
  });

  // Why this test matters: the switches of the address tell a fault from a
  // setting. A run that came back with others would be two runs in one.
  it("keeps its switches for the pieces that come after", async () => {
    const v = await all({ search: "?round=0" });
    await trained(v);
    await v.dies();
    const back = await settled(visit(v.bed));
    await back.run.resume();
    await idle();
    const open = back.opened();
    expect(open?.type === "open" && open.setup.switches.round).toBe(false);
  });
});

describe("a storage that is full", () => {
  // Why this test matters: the pieces that fit stay, the person hears that a
  // crash would cost the newest, and the run itself loses nothing.
  it("keeps the pieces that fit, says so, and saves all in the end", async () => {
    const v = await all();
    await trained(v);
    v.tab.failOf = /^write .*ply$/;
    await trained(v);
    expect(state(v)).toMatchObject({ unkept: true, piece: 3 });
    expect(wordsOf(state(v)).line).toMatch(/crash would lose it/);
    await trained(v);
    expect((await saved(v)).splats).toEqual(ALL);
    await v.dies();
    const back = await settled(visit(v.bed));
    expect(state(back).finished).toEqual([1]);
  });
});

describe("the time of a whole walk", () => {
  const store = (kept: Pace | null) => {
    const seen: Pace[] = [];
    return {
      seen,
      pace: { read: () => kept, write: (p: Pace) => void seen.push(p) },
    };
  };
  /** Trains a piece, `ms` for each of 80 batches of a hundred steps. */
  function slowly(v: LiveVisit, clock: { ms: number }, ms: number) {
    const minutes: number[] = [];
    const ring: number[] = [];
    const note = () => {
      minutes.push(state(v).minutes ?? NaN);
      ring.push(progressOf(state(v)));
    };
    note();
    for (let step = 100; step <= STEPS; step += 100) {
      clock.ms += ms;
      v.say({ type: "step", step, from: 0, until: STEPS });
      note();
    }
    return { minutes, ring };
  }
  const falls = (xs: number[]) =>
    expect(xs).toEqual([...xs].sort((a, b) => b - a));
  const grows = (xs: number[]) =>
    expect(xs).toEqual([...xs].sort((a, b) => a - b));

  // Why this test matters: a number that jumps back looks like lost work. It
  // may only do so once, when a piece has shown how fast this device is.
  it("only falls within a piece, and is corrected after the first", async () => {
    const clock = { ms: 0 };
    const { pace, seen } = store(null);
    const v = await all({ pace, now: () => clock.ms });
    const first = slowly(v, clock, 10_000);
    falls(first.minutes);
    grows(first.ring);
    const guessed = first.minutes.at(-1) ?? NaN;
    await v.end(STEPS, "piece 1");
    // 0.1 s a step in place of the guess: 13.3 minutes for each of two pieces.
    expect(seen.at(-1)?.stepMs).toBeCloseTo(100, 0);
    expect(state(v).minutes).toBe(27);
    expect(guessed).toBeLessThan(27);
    const second = slowly(v, clock, 10_000);
    falls(second.minutes);
    grows([...first.ring, ...second.ring]);
    expect(second.ring[0]).toBeCloseTo(1 / 3, 5);
    expect(second.minutes.at(-1)).toBe(14);
  });

  // Why this test matters: a computer that slept through the night would tell
  // of days for the next walk, and nobody would begin it.
  it("learns nothing from a piece during which the page was out of sight", async () => {
    const clock = { ms: 0 };
    const { pace, seen } = store(null);
    const v = await all({ pace, now: () => clock.ms });
    v.run.hidden();
    slowly(v, clock, 100_000);
    await v.end(STEPS, "piece 1");
    expect(seen).toEqual([]);
    slowly(v, clock, 10_000);
    await v.end(STEPS, "piece 2");
    expect(seen).toHaveLength(1);
  });

  // Why this test matters: an hour that was said to be twenty minutes is a dead
  // phone. What the device showed before is what counts, and a guess is named.
  it("comes from what this device took before, else it is told as a guess", async () => {
    const guess = await asked({ place: recorded });
    expect(state(guess).ask?.measured).toBe(false);
    expect(wordsOf(state(guess)).line).toMatch(/guess/);
    const { pace } = store({ photoMs: 1000, stepMs: 100 });
    const v = await asked({ place: recorded, pace });
    // 16 photos and 8,000 steps a piece, the last one of 16 photos too.
    expect(state(v).ask).toEqual({ minutes: 41, first: 14, measured: true });
    expect(wordsOf(state(v)).line).not.toMatch(/guess/);
  });
});

describe("the export of several splats", () => {
  const ready = async (over: Visit) => {
    const v = await all({
      toSpz: async (ply) => new Blob([`spz of ${await ply.text()}`]),
      ...over,
    });
    expect(v.run.files()).toBeNull();
    for (let i = 0; i < 3; i++) await trained(v);
    const files = await v.run.files();
    if (files === null) throw new Error("no files");
    return { v, files };
  };

  // Why this test matters: an editor opens one file as one scene.
  it("is one file where they can be joined", async () => {
    const { files } = await ready({});
    expect(files.zipped).toBe(false);
    expect(await files.ply.text()).toBe("joined piece 1 + piece 2 + piece 3");
    expect(await files.spz?.text()).toMatch(/^spz of joined/);
  });

  // Why this test matters: a file too large for the device's memory would end
  // the page at the very end. Each splat alone is as good.
  it.each<[string, Visit]>([
    ["too large", { joinMost: 10 }],
    ["not to be joined", { join: () => Promise.reject(new Error("no")) }],
  ])("is a file for each where they are %s", async (_, over) => {
    const { files, v } = await ready(over);
    expect(files.zipped).toBe(true);
    const texts = await withZipBlobDirectory(files.ply, async (dir) =>
      Promise.all(
        ["01.ply", "02.ply", "03.ply"].map(async (p) =>
          (await dir.read(p)).text(),
        ),
      ),
    );
    expect(texts).toEqual([
      "turned piece 1",
      "turned piece 2",
      "turned piece 3",
    ]);
    expect(files.spz).not.toBeNull();
    expect(v.log.text()).toMatch(/one file a piece/);
    // A second look makes nothing anew.
    expect(await v.run.files()).toBe(files);
  });
});
