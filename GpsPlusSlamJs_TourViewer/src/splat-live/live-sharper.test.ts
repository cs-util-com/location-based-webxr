/**
 * Why these tests matter: a finished splat is made sharper for many more
 * minutes, and the page must never have less to give than that first splat.
 * Here the page's whole way is walked, on a storage that works as the real one
 * does and with a worker the test speaks for.
 */
import { describe, expect, it, vi } from "vitest";

import type { GpuProbe } from "../splat-trainer/trainer-adapter.js";
import { keptBed } from "../test-support/kept-run-bed.js";
import { idle, LIVE_DIR } from "../test-support/live-run-bed.js";
import {
  type LiveVisit,
  saved,
  settled,
  STEPS,
  visit,
  type Visit,
} from "../test-support/live-visit-bed.js";
import { controlOf } from "./live-control.js";
import { canSharpen, liveActions as A } from "./live-slice.js";
import { wordsOf } from "./live-words.js";
import type { FromLive } from "./live-trainer.js";

const ONE = "stretches/01.ply";
/** The end of the longer plan of a run of `STEPS`. */
const LONG = 2 * STEPS;

/** A visit whose run is over, at 40 steps a second. */
async function over(bed = keptBed(LIVE_DIR), how: Visit = {}, renewedS = 0) {
  const v = await settled(visit(bed, how));
  await v.open("walk.zip");
  await v.splat(500);
  await end(v, STEPS, 21, renewedS);
  return { bed, v };
}
/** The worker ends the run it has. */
async function end(
  v: LiveVisit,
  step: number,
  heldOutDb: number | null,
  renewedS = 0,
) {
  v.say({
    ...{ type: "ended", ply: new Blob([`splat ${String(step)}`]) },
    carry: { radius: 3, lastRefine: 6000 },
    result: {
      ...{ step, splats: 9, heldOutDb, atCameraDb: 25, photosUsed: 5 },
      speed: { steps: STEPS, s: STEPS / 40, restedS: 0, renewedS },
    },
  } satisfies FromLive);
  await idle();
}
const sharpen = async (v: LiveVisit): Promise<void> => {
  await v.run.sharpen();
  await idle();
};
const inPicture = async (v: LiveVisit) => v.shown.at(-1)?.text();
const toSave = async (v: LiveVisit) => (await saved(v)).splats[ONE];
/** As the page does it: what is shown is packed, and is in a file. */
const save = async (v: LiveVisit): Promise<string | undefined> => {
  v.store.dispatch(A.saveChanged("saving"));
  const what = await toSave(v);
  v.run.saved();
  v.store.dispatch(A.saveChanged("saved"));
  await idle();
  return what;
};
const state = (v: LiveVisit) => v.store.getState();

/** A browser in which the page died while it made the splat sharper. */
async function died() {
  const { bed, v } = await over();
  await sharpen(v);
  await v.splat(9000);
  await v.dies();
  return bed;
}

describe("making a finished splat sharper", () => {
  // Why this test matters: the minutes are what the person decides by. They are
  // the device's own speed, at the higher price of a step.
  it("is offered with the minutes of this device", async () => {
    const { v } = await over();
    // 8,000 steps more, 1.9 times as long as at 40 a second.
    expect(state(v).offer).toBe(Math.ceil((8000 * 1.9) / 40 / 60));
  });

  // Why this test matters: the picture is renewed in the longer run as in the
  // first one. Left out, the promise is short by up to a quarter, also after a
  // reload.
  it("counts in what the renewals of the picture took", async () => {
    const { bed, v } = await over(undefined, {}, 160);
    // 8,000 steps more: 1.9 times 25 ms and 20 ms of renewals each.
    const minutes = Math.ceil((8000 * (1.9 * 25 + 20)) / 60_000);
    expect(state(v).offer).toBe(minutes);
    await v.dies();
    expect(state(await settled(visit(bed))).offer).toBe(minutes);
  });

  // Why this test matters: moving splats makes the later steps slower than the
  // ones the speed was read from. A countdown that begins too low and then
  // stands still looks like a page that hangs.
  it("never counts below the plan's own price while splats are moved", async () => {
    let ms = 0;
    const { v } = await over(undefined, { now: () => ms });
    await sharpen(v);
    // Four times as fast as the plan has it.
    const at = (step: number) => {
      v.say({ type: "step", step, from: 0, until: LONG });
      return state(v).minutes;
    };
    let step = STEPS;
    const tooLow: number[] = [];
    for (; step < 11_800; step += 200) {
      const minutes = at(step);
      ms += 2500;
      const price = Math.ceil(((LONG - step) * 1.9 * 25) / 60_000);
      if (minutes !== null && minutes < price) tooLow.push(step);
    }
    expect(tooLow).toEqual([]);
    expect(state(v).minutes).toBe(4);
    // No splats are moved from here on: the speed is what counts.
    expect(at(12_000)).toBe(1);
  });

  // Why this test matters: a run ended early has more steps to go, and the
  // minutes must say so.
  it("goes on from the step a run was ended at", async () => {
    const v = await settled(visit(keptBed(LIVE_DIR)));
    await v.open("walk.zip");
    await v.splat(2000);
    v.run.pause();
    v.run.goodEnough();
    await end(v, 2300, 19);
    expect(state(v).offer).toBe(Math.ceil((13_700 * 1.9) / 40 / 60));
    await sharpen(v);
    expect(v.opens().at(-1)).toMatchObject({ resume: { step: 2300 } });
  });

  // Why this test matters: these are the values the gain was measured with.
  it("hands the finished splat to the trainer with the longer plan", async () => {
    const { v } = await over();
    await sharpen(v);
    const [was, now] = v.opens();
    if (was?.type !== "open" || now?.type !== "open") throw new Error("no job");
    expect(now).toMatchObject({ reuse: true, setup: was.setup });
    expect(now.job).toEqual({ ...was.job, maxIters: LONG });
    expect(now.photos).toHaveLength(was.photos.length);
    // The next moving of splats is counted from here.
    expect(now.resume).toMatchObject({
      ...{ step: STEPS, radius: 3, lastRefine: STEPS },
    });
    expect(await now.resume?.ply.text()).toBe("splat 8000");
    // A second worker, never beside the first one.
    expect(v.workers.most).toBe(1);
  });

  // Why this test matters: it is a run like the first one: held, ended early,
  // and renewed in the picture.
  it("pauses, goes on and ends early as the first run does", async () => {
    const { v } = await over();
    await sharpen(v);
    await v.splat(9000);
    expect(await inPicture(v)).toBe("splat 9000");
    expect(v.phase()).toBe("training");
    v.run.pause();
    expect(controlOf(state(v))).toMatchObject({
      ...{ main: { does: "continue" }, second: { does: "enough" } },
    });
    v.run.goOn();
    v.run.pause();
    v.run.goodEnough();
    expect(v.types().slice(-4)).toEqual(["pause", "pause", "pause", "finish"]);
    await end(v, 9300, 22);
    expect(state(v)).toMatchObject({
      ...{ phase: "ended", sharper: { shows: "sharper" } },
      kept: { step: 9300 },
    });
    // What is left of the plan is offered again.
    expect(state(v).offer).toBe(Math.ceil((6700 * 1.9) / 40 / 60));
  });

  // Why this test matters: going on is from the newest splat, so the picture
  // must turn to it, whichever of the two was being looked at.
  it("goes on from the sharper splat while the first one is shown", async () => {
    const { v } = await over();
    await sharpen(v);
    await v.splat(9000);
    v.run.pause();
    v.run.goodEnough();
    await end(v, 9300, 22);
    v.run.switchSplat();
    await idle();
    expect(await inPicture(v)).toBe("splat 8000");
    await sharpen(v);
    expect(v.opens().at(-1)).toMatchObject({ resume: { step: 9300 } });
    expect(await inPicture(v)).toBe("splat 9300");
    await end(v, LONG, 23);
    v.run.switchSplat();
    expect(await toSave(v)).toBe("splat 8000");
  });

  // Why this test matters: both are there, the picture shows the one that is
  // saved, and the log has both scores.
  it("ends with both splats, and saves the one that is shown", async () => {
    const { v } = await over();
    await sharpen(v);
    await end(v, LONG, 21.5);
    expect(await inPicture(v)).toBe("splat 16000");
    expect(await toSave(v)).toBe("splat 16000");
    expect(wordsOf(state(v)).line).toMatch(/sharper/);

    v.run.switchSplat();
    await idle();
    expect(await inPicture(v)).toBe("splat 8000");
    expect(await toSave(v)).toBe("splat 8000");
    expect(state(v).kept?.result?.heldOutDb).toBe(21);
    const files = await v.run.files();
    expect(await files?.ply.text()).toBe("turned splat 8000");

    v.run.switchSplat();
    await idle();
    expect(await inPicture(v)).toBe("splat 16000");
    expect(await toSave(v)).toBe("splat 16000");
    expect(v.log.text()).toMatch(/first.*21\.00 dB.*sharper.*21\.50 dB/);
    // At the end of the longer plan there is nothing more to offer.
    expect(state(v).offer).toBeNull();
  });

  // Why this test matters: more minutes do not always give a better splat, least
  // of all when they were cut short. Save takes what is shown, so that must not
  // be a worse one than the person had.
  it.each([
    ["lower", 20.5],
    ["equal", 21],
    ["missing", null],
  ])("keeps the first splat shown where the score is %s", async (_, db) => {
    const { bed, v } = await over();
    await sharpen(v);
    await v.splat(9000);
    v.run.pause();
    v.run.goodEnough();
    await end(v, 9300, db);
    expect(state(v).sharper?.shows).toBe("first");
    expect(await inPicture(v)).toBe("splat 8000");
    expect(await toSave(v)).toBe("splat 8000");
    expect(wordsOf(state(v))).toEqual({
      head: "This is your first splat",
      line: "The longer run did not score better, so your first splat is shown. Compare the two. Save keeps the first one.",
    });
    v.run.switchSplat();
    await idle();
    expect(await inPicture(v)).toBe("splat 9300");
    expect(await toSave(v)).toBe("splat 9300");
    expect(wordsOf(state(v)).line).toMatch(
      /^It did not score better than the first one\./,
    );
    await v.dies();
    const back = await settled(visit(bed));
    expect(await inPicture(back)).toBe("splat 8000");
    expect(wordsOf(state(back)).line).toMatch(/^The longer run did not score/);
  });

  // Why this test matters: the last picture of the longer run can arrive after
  // the person went back to the first splat; it must not become what is saved.
  it("keeps the choice when a late picture arrives", async () => {
    const { v } = await over();
    await sharpen(v);
    // The last splat is still on its way into the picture.
    v.say({
      ...{ type: "splat", step: 15_000, ply: new Blob(["splat 15000"]) },
      carry: { radius: 3, lastRefine: 0 },
    });
    const ends = end(v, LONG, 22);
    v.run.switchSplat();
    await ends;
    expect(state(v)).toMatchObject({
      ...{ kept: { step: STEPS }, sharper: { shows: "first" } },
    });
    expect(await toSave(v)).toBe("splat 8000");
    expect(await inPicture(v)).toBe("splat 8000");
  });

  // Why this test matters: a longer run on this phone is slower for each step. Kept
  // as the phone's pace it would make every later promise too long.
  it("does not count as the pace of this device", async () => {
    const paces: unknown[] = [];
    let ms = 0;
    const { v } = await over(undefined, {
      ...{ now: () => ms },
      pace: { read: () => null, write: (p) => void paces.push(p) },
    });
    const before = paces.length;
    await sharpen(v);
    v.say({ type: "step", step: 8001, from: 0, until: LONG });
    ms += 900_000;
    await end(v, LONG, 22);
    expect(paces).toHaveLength(before);
  });
});

// Why this test matters: a longer run is the likeliest moment for the page to
// die. A splat that is neither stored nor in a file would be gone with it.
it("is not begun while the first splat is only in memory", async () => {
  const v = await settled(visit(keptBed(LIVE_DIR)));
  v.tab.failOf = /^write .*ply$/;
  await v.open("walk.zip");
  await end(v, STEPS, 21);
  await sharpen(v);
  expect(v.phase()).toBe("ended");
  expect(v.opens()).toHaveLength(1);
  expect(wordsOf(state(v)).line).toMatch(/sharper once it is saved\.$/);
  await save(v);
  await sharpen(v);
  expect(v.opens()).toHaveLength(2);
});

describe("a longer run that goes wrong", () => {
  // Why this test matters: a card that fails, no memory, no net: each must end
  // with the first splat in the picture, ready to be saved.
  it.each<[string, (v: LiveVisit) => unknown]>([
    ["a card", (v) => v.say({ type: "failed", say: "It broke.", card: true })],
    ["memory", (v) => v.say({ type: "failed", say: "Memory ran out." })],
    ["a script", (v) => v.voices.at(-1)?.onerror?.({ message: "no net" })],
  ])("shows the first splat again after %s failed", async (_, fails) => {
    for (const later of [false, true]) {
      const { v } = await over();
      await sharpen(v);
      if (later) await v.splat(9000);
      fails(v);
      await idle();
      expect(v.phase()).toBe("ended");
      expect(await inPicture(v)).toBe("splat 8000");
      expect(controlOf(state(v))?.main).toMatchObject({ does: "save" });
      expect(wordsOf(state(v))).toEqual({
        head: "Making it sharper did not work",
        line: "Here is your first splat again, as it was.",
      });
      expect(await toSave(v)).toBe("splat 8000");
      expect(v.workers.now).toBe(0);
      // What the longer run had to show can still be looked at.
      expect(state(v).sharper === null).toBe(!later);
    }
  });

  // Why this test matters: the longer run can fail while its first picture is
  // still on its way. That picture must not become what is saved.
  it("is not overtaken by a late picture of the run that failed", async () => {
    const { bed, v } = await over();
    await sharpen(v);
    v.say({
      ...{ type: "splat", step: 9000, ply: new Blob(["splat 9000"]) },
      carry: { radius: 3, lastRefine: 0 },
    });
    v.say({ type: "failed", say: "It broke.", card: true });
    await idle();
    expect(state(v)).toMatchObject({
      ...{ phase: "ended", sharper: null },
      kept: { step: STEPS, result: { heldOutDb: 21 } },
    });
    expect(await inPicture(v)).toBe("splat 8000");
    expect(await toSave(v)).toBe("splat 8000");
    await v.dies();
    const back = await settled(visit(bed));
    back.run.switchSplat();
    expect(await toSave(back)).toBe("splat 8000");
  });

  // Why this test matters: the card can be gone before anything trains.
  it("shows the first splat again where the card is gone", async () => {
    const card: GpuProbe = { kind: "ready" };
    const { v } = await over(undefined, { gpu: card });
    Object.assign(card, { kind: "no-adapter", detail: "" });
    await sharpen(v);
    expect(v.phase()).toBe("ended");
    expect(v.opens()).toHaveLength(1);
    expect(await inPicture(v)).toBe("splat 8000");
    expect(await toSave(v)).toBe("splat 8000");
  });

  // Why this test matters: without the picture's memory nothing can be shown,
  // but the first splat can still be saved.
  it("can still save the first splat when the picture is lost", async () => {
    const { v } = await over();
    await sharpen(v);
    await v.splat(9000);
    v.run.pictureLost();
    await idle();
    expect(v.phase()).toBe("failed");
    expect(await toSave(v)).toBe("splat 8000");
  });
});

// Why this test matters: the device can take the picture's memory back while
// both are there. Neither is lost by it, so both must be in reach.
it("can still save both splats when the picture is lost at the end", async () => {
  const { bed, v } = await over();
  await sharpen(v);
  await end(v, LONG, 22);
  v.run.pictureLost();
  await idle();
  expect(v.phase()).toBe("failed");
  const pictures = v.shown.length;
  expect(await save(v)).toBe("splat 16000");
  v.run.switchSplat();
  expect(await save(v)).toBe("splat 8000");
  // There is no picture to put it into.
  expect(v.shown).toHaveLength(pictures);
  expect(await bed.keys()).toEqual([]);
});

describe("a longer run after the page died", () => {
  // Why this test matters: both ways must be there, and going on must be the
  // same longer run, not a new one.
  it("goes on where it stopped", async () => {
    const back = await settled(visit(await died()));
    expect(back.phase()).toBe("returned");
    expect(await inPicture(back)).toBe("splat 9000");
    expect(controlOf(state(back))).toMatchObject({
      main: { does: "go-on" },
      second: { does: "enough", text: "First splat" },
    });
    expect(back.sent).toEqual([]);
    await back.run.resume();
    await idle();
    expect(back.opened()).toMatchObject({
      ...{ reuse: true, job: { maxIters: LONG } },
      resume: { step: 9000, lastRefine: 0 },
    });
    await end(back, LONG, 23);
    expect(await toSave(back)).toBe("splat 16000");
    back.run.switchSplat();
    expect(await toSave(back)).toBe("splat 8000");
  });

  // Why this test matters: whoever takes the first splat has it at once,
  // without the card, and it is what is saved.
  it("gives the first splat at a tap, and does not ask again", async () => {
    const bed = await died();
    const back = await settled(visit(bed));
    back.run.goodEnough();
    await idle();
    expect(back.phase()).toBe("ended");
    expect(back.sent).toEqual([]);
    expect(await inPicture(back)).toBe("splat 8000");
    expect(await toSave(back)).toBe("splat 8000");
    await back.dies();
    const again = await settled(visit(bed));
    expect(state(again)).toMatchObject({
      ...{ phase: "ended", sharper: { shows: "first" } },
    });
    expect(await toSave(again)).toBe("splat 8000");
    // The other one has no score, so nothing is claimed of it.
    expect(wordsOf(state(again)).line).toMatch(/^Compare the two\./);
  });

  // Why this test matters: a run that ended and was not saved has both splats
  // at the next visit, and can still be made sharper there.
  it("comes back over, with both splats or the offer", async () => {
    const { bed, v } = await over();
    await v.dies();
    const back = await settled(visit(bed));
    expect(state(back)).toMatchObject({ phase: "ended", sharper: null });
    expect(state(back).offer).toBeGreaterThan(0);
    await sharpen(back);
    await end(back, LONG, 23);
    await back.dies();
    const again = await settled(visit(bed));
    expect(await inPicture(again)).toBe("splat 16000");
    again.run.switchSplat();
    await idle();
    expect(await inPicture(again)).toBe("splat 8000");
  });

  // Why this test matters: a longer splat that the device cannot show must not
  // hide the first one.
  it("shows the first splat where the longer one cannot be shown", async () => {
    const bed = await died();
    const back = await settled(visit(bed, { cannotShow: /9000/ }));
    expect(back.phase()).toBe("ended");
    expect(await inPicture(back)).toBe("splat 8000");
    expect(await toSave(back)).toBe("splat 8000");
    expect(wordsOf(state(back)).line).toMatch(
      /^The sharper one could not be shown just now\. It can still be saved\./,
    );
    expect(back.log.text()).toMatch(
      /splat of step 9000 of an earlier visit could not be shown/,
    );
    // It is whole all the same: it can be saved, and gone on with.
    expect(state(back).offer).toBeGreaterThan(0);
    back.run.switchSplat();
    await idle();
    expect(wordsOf(state(back)).line).toMatch(
      /^It could not be shown just now, so the picture stays as it was\./,
    );
    expect(await save(back)).toBe("splat 9000");
    expect(await bed.keys()).toHaveLength(4);
    await back.dies();
    expect((await settled(visit(bed))).phase()).toBe("returned");
  });

  // Why this test matters: the first splat is the shown one now where the longer
  // run did not pay, and one that cannot be shown must not hide the other.
  it("shows the longer splat where the first one cannot be shown", async () => {
    const { bed, v } = await over();
    await sharpen(v);
    await end(v, LONG, 20);
    await v.dies();
    const back = await settled(visit(bed, { cannotShow: /8000/ }));
    expect(back.phase()).toBe("ended");
    expect(await inPicture(back)).toBe("splat 16000");
    expect(await toSave(back)).toBe("splat 16000");
    expect(wordsOf(state(back)).line).toMatch(
      /The first one could not be shown just now\. It can still be saved\./,
    );
    // The card names the one that Save takes, over the picture of the other.
    back.run.switchSplat();
    await idle();
    expect(await inPicture(back)).toBe("splat 16000");
    expect(wordsOf(state(back))).toMatchObject({
      head: "This is your first splat",
      line: expect.stringMatching(
        /It could not be shown just now, so the picture stays as it was\./,
      ) as string,
    });
    expect(await toSave(back)).toBe("splat 8000");
  });

  // Why this test matters: "here is your first splat again" over the picture of
  // the run that failed is a wrong picture for the splat that is saved.
  it("says so where a longer run failed and the first one cannot be shown", async () => {
    const cannotShow = /none/;
    const { v } = await over(undefined, { cannotShow });
    await sharpen(v);
    await v.splat(9000);
    cannotShow.compile("8000");
    v.say({ type: "failed", say: "It broke.", card: true });
    await idle();
    expect(wordsOf(state(v))).toEqual({
      head: "Making it sharper did not work",
      line: "Your first splat is as it was. It could not be shown just now, so the picture stays as it was.",
    });
    expect(await toSave(v)).toBe("splat 8000");
  });
});

describe("a sharper splat that cannot be read back or shown", () => {
  /** The storage does not give the longer run's splat. */
  async function unread() {
    const { bed, v } = await over();
    await sharpen(v);
    await end(v, LONG, 22);
    await v.dies();
    const record = JSON.parse((await bed.text("record")) ?? "") as {
      parts: { sharper: { splat: string } }[];
    };
    const back = visit(bed);
    back.tab.unreadable = new RegExp(record.parts[0]?.sharper.splat ?? "none");
    await settled(back);
    return { bed, back };
  }

  // Why this test matters: this was a silent loss: the page showed the first
  // splat alone, and its save emptied the storage of both.
  it("stays stored through a save of the first one, and is told of", async () => {
    const { bed, back } = await unread();
    const TOLD =
      /A sharper splat is here too, but it could not be read just now/;
    expect(await inPicture(back)).toBe("splat 8000");
    expect(state(back).sharper).toBeNull();
    expect(wordsOf(state(back)).line).toMatch(TOLD);
    expect(back.log.text()).toMatch(/sharper splat .*could not be read/);
    expect(await save(back)).toBe("splat 8000");
    expect(wordsOf(state(back)).line).toMatch(TOLD);
    expect(await bed.keys()).toHaveLength(4);
    await back.dies();
    const again = await settled(visit(bed));
    expect(await inPicture(again)).toBe("splat 16000");
    expect(await save(again)).toBe("splat 16000");
    expect(await bed.keys()).toEqual([]);
  });

  // Why this test matters: a new longer run is asked for with that word on the
  // card. Until it has a splat of its own the old one must stay.
  it("gives way to the first splat of a new longer run", async () => {
    const { bed, back } = await unread();
    expect(wordsOf(state(back)).line).toMatch(
      /Making it sharper again takes its place\./,
    );
    await sharpen(back);
    const before = await bed.text("record");
    expect(before).toContain('"step":16000');
    await back.splat(9000);
    await back.dies();
    const again = await settled(visit(bed));
    expect(await inPicture(again)).toBe("splat 9000");
    again.run.goodEnough();
    expect(await toSave(again)).toBe("splat 8000");
  });

  // Why this test matters: the longer run took minutes. A picture that fails
  // at its very end must not lose what it made, nor show an older one as it.
  it("leaves the first one shown at the end of the run, and both to save", async () => {
    const { bed, v } = await over(undefined, { cannotShow: /16000/ });
    await sharpen(v);
    await v.splat(9000);
    await end(v, LONG, 22);
    expect(await inPicture(v)).toBe("splat 8000");
    expect(wordsOf(state(v))).toEqual({
      head: "This is your first splat",
      line: "The sharper one could not be shown just now. It can still be saved. Save keeps the first one.",
    });
    expect(await save(v)).toBe("splat 8000");
    v.run.switchSplat();
    await idle();
    expect(await save(v)).toBe("splat 16000");
    expect(await bed.keys()).toEqual([]);
  });
});

describe("saving one of the two splats", () => {
  // Why this test matters: this is the way a splat was lost: the file held one
  // of them, and the browser let go of both.
  it("keeps the other one through a reload, and offers it", async () => {
    for (const first of [false, true]) {
      const scanDone = vi.fn(() => Promise.resolve());
      const bed = keptBed(LIVE_DIR);
      const v = await settled(visit(bed, { scanDone }));
      await v.open("walk.zip", 6, "one");
      await end(v, STEPS, 21);
      await sharpen(v);
      await end(v, LONG, 22);
      if (first) v.run.switchSplat();
      const [mine, other] = first
        ? ["splat 8000", "splat 16000"]
        : ["splat 16000", "splat 8000"];
      expect(await save(v)).toBe(mine);
      expect(scanDone).not.toHaveBeenCalled();
      await v.dies();

      const back = await settled(visit(bed, { scanDone }));
      expect(await inPicture(back)).toBe(other);
      expect(wordsOf(state(back)).line).toMatch(
        first
          ? /first splat is saved, this one/
          : /sharper splat is saved, this/,
      );
      expect(await save(back)).toBe(other);
      // Only now nothing is needed any more.
      expect(await bed.keys()).toEqual([]);
      expect(scanDone.mock.calls).toEqual([["one"]]);
    }
  });

  const LEFT = /is still here/;

  // Why this test matters: the storage is emptied once both are in files, so
  // the card must not name one of them as still here then. A tab that dies
  // right after the tap must not make the page forget the file.
  it("remembers the first file where the longer run died at its start", async () => {
    const { bed, v } = await over();
    expect(await save(v)).toBe("splat 8000");
    await sharpen(v);
    await v.dies();
    const back = await settled(visit(bed));
    expect(wordsOf(state(back)).head).toBe("Saved");
    expect(wordsOf(state(back)).line).not.toMatch(/never saved/);
    await sharpen(back);
    await end(back, LONG, 22);
    expect(await save(back)).toBe("splat 16000");
    expect(wordsOf(state(back)).line).not.toMatch(LEFT);
    expect(await bed.keys()).toEqual([]);
  });

  // Why this test matters: whoever saves again may do so because no file came.
  // Unless that save comes to something, that splat must stay stored.
  it.each(["idle", "failed", "unproven"] as const)(
    "lets go of nothing after a second save that ended as %s",
    async (how) => {
      const { bed, v } = await over();
      await sharpen(v);
      await end(v, LONG, 22);
      await save(v);
      v.store.dispatch(A.saveChanged("saving"));
      v.store.dispatch(A.saveChanged(how));
      v.run.switchSplat();
      expect(await save(v)).toBe("splat 8000");
      expect(wordsOf(state(v)).line).toMatch(
        /Your sharper splat is still here and not saved\.$/,
      );
      expect(await bed.keys()).toHaveLength(4);
      v.run.switchSplat();
      expect(await save(v)).toBe("splat 16000");
      expect(wordsOf(state(v)).line).not.toMatch(LEFT);
      expect(await bed.keys()).toEqual([]);
    },
  );

  // Why this test matters: the longer run's newest splat can be saved before
  // its end. A reload that forgets it says of a splat that is gone that it is
  // still here.
  it("remembers the file of a longer run that can go on", async () => {
    const { bed, v } = await over();
    await sharpen(v);
    await v.splat(9000);
    v.say({ type: "failed", say: "It broke.", card: true });
    await idle();
    v.run.switchSplat();
    expect(await save(v)).toBe("splat 9000");
    await v.dies();
    const back = await settled(visit(bed));
    expect(wordsOf(state(back))).toEqual({
      head: "Your splat is still here",
      line: "Go on making it sharper, or take your first splat. Your sharper splat is saved already. Another recording takes its place.",
    });
    back.run.goodEnough();
    await idle();
    expect(await save(back)).toBe("splat 8000");
    expect(wordsOf(state(back)).line).not.toMatch(LEFT);
    expect(await bed.keys()).toEqual([]);
  });

  // Why this test matters: the photos are what makes the other one sharper, so
  // they must not go with the first file either.
  it("does not let the photos go", async () => {
    const { bed, v } = await over();
    await sharpen(v);
    await v.splat(9000);
    v.run.pause();
    v.run.goodEnough();
    await end(v, 9300, 22);
    await v.dies();
    const back = await settled(visit(bed));
    await save(back);
    expect(state(back).offer).toBeGreaterThan(0);
    back.run.switchSplat();
    await save(back);
    expect(state(back).offer).toBeNull();
  });
});

describe("after it was saved", () => {
  // Why this test matters: the page still holds the photos, so it can go on;
  // and then the first splat must be stored again beside the new one.
  it("can still be made sharper, and is stored anew", async () => {
    const { bed, v } = await over();
    await saved(v);
    v.run.saved();
    await idle();
    expect(await bed.keys()).toEqual([]);
    expect(state(v).offer).toBeGreaterThan(0);
    await sharpen(v);
    await v.splat(9000);
    await v.dies();
    const back = await settled(visit(bed));
    expect(back.phase()).toBe("returned");
    back.run.goodEnough();
    expect(await toSave(back)).toBe("splat 8000");
  });

  // Why this test matters: the photos of a run that came back lie in the
  // storage that a save empties. A button there would lead nowhere.
  it("is not offered where the photos went with the save", async () => {
    const { bed, v } = await over();
    await v.dies();
    const back = await settled(visit(bed));
    await saved(back);
    back.run.saved();
    await idle();
    expect(state(back).offer).toBeNull();
  });
});

// Why this test matters: that address measures AR beside a run that trains. The
// longer run would take the card from it, and its minutes would be wrong.
it("is not offered while AR is measured", async () => {
  const bed = keptBed(LIVE_DIR);
  const { v } = await over(bed, { search: "?beside=ar" });
  expect(v.phase()).toBe("ended");
  expect(state(v).offer).toBeNull();
  expect(canSharpen(state(v))).toBe(false);
  await v.dies();
  const back = await settled(visit(bed, { search: "?beside=ar" }));
  expect(back.phase()).toBe("ended");
  expect(state(back).offer).toBeNull();
});

// Why this test matters: the pieces of a long walk have let go of their
// photos. A button that made only one of them sharper would promise too much.
it("is not offered for a walk of several pieces", async () => {
  const v = await settled(visit(keptBed(LIVE_DIR)));
  await v.open("walk.zip", 48);
  v.run.choose("all");
  for (let i = 0; i < state(v).pieces; i++) await v.end();
  expect(v.phase()).toBe("ended");
  expect(state(v).offer).toBeNull();
  expect(wordsOf(state(v)).line).toMatch(
    / Only a single splat can be made sharper so far\.$/,
  );
});
