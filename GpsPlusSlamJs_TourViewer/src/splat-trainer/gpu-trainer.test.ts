import { describe, expect, it } from "vitest";

import { buildSyntheticRecording } from "../test-support/synthetic-recording.js";
import { jobForCard, judgeGpuRun } from "./gpu-trainer.js";
import { readSplatInputs, type SplatInputs } from "./recording-reader.js";
import { planWindowJob } from "./splat-inputs.js";
import { TRAINER_DEFAULTS as SETTINGS } from "./trainer-defaults.js";
import type { AdapterLimits } from "./training-budget.js";
import { type PlannedWindow, windowPlanner } from "./window-plan.js";

async function stretch(
  frames = 6,
  census: Partial<SplatInputs["census"]> = {},
) {
  const rec = await buildSyntheticRecording({ frames });
  const read = await readSplatInputs(rec.file);
  if (read.kind !== "read") throw new Error(read.reason);
  const [planned] = windowPlanner()(read.inputs);
  if (planned === undefined) throw new Error("no window");
  const inputs = {
    ...read.inputs,
    census: { ...read.inputs.census, ...census },
  };
  return { inputs, planned };
}
type Stretch = Awaited<ReturnType<typeof stretch>>;

const on = ({ inputs, planned }: Stretch, limits?: AdapterLimits) =>
  jobForCard(inputs, planned, SETTINGS, limits);
const fitting = (s: Stretch, limits?: AdapterLimits) => {
  const card = on(s, limits);
  if (card.kind !== "fits") throw new Error(card.detail);
  return card;
};
const whole = ({ inputs, planned }: Stretch) =>
  planWindowJob(inputs, planned, SETTINGS);

/** The WebGPU default limits. */
const USUAL = {
  maxStorageBufferBindingSize: 128 * 2 ** 20,
  maxBufferSize: 256 * 2 ** 20,
};

/**
 * Why these tests matter: a stretch whose photos do not fit the card fails deep
 * in the trainer, after minutes, or takes the tab down with it.
 */
describe("jobForCard", () => {
  // Why: even at the smallest size a photo may have it would not fit, so the
  // page has to say so before anything starts.
  it("refuses a stretch whose photos the card cannot hold", async () => {
    // A 90 kB photo budget: 30 kB of the card's own bytes in half the
    // binding, at 4 bytes a pixel against the budget's 12.
    const limits = { maxStorageBufferBindingSize: 6e4, maxBufferSize: 1.2e5 };
    expect(on(await stretch(), limits)).toEqual({
      kind: "too-small",
      detail: "This graphics card allows too little memory for the photos.",
    });
  });

  // Why: the trainer shrinks its photos to this budget. At its own fixed one
  // they would take more than such a card binds. The budget counts 12 bytes a
  // pixel and the card holds 4, so half the binding is 3 / 2 of it.
  it("hands on the budget of a card with the usual limits", async () => {
    const s = await stretch();
    expect(fitting(s, USUAL)).toEqual({
      kind: "fits",
      job: { ...whole(s), photoBudgetBytes: 192 * 2 ** 20 },
      fewer: null,
    });
  });

  // Why: the card's budget and the photo size are two checks; a photo size
  // the budget cannot judge (here a frame width that is not a whole
  // number) must not throw the good budget away with it.
  it("keeps the card's budget when the photo size cannot be judged", async () => {
    const s = await stretch(6, { frameWidth: 640.5 });
    expect(fitting(s, USUAL).job.photoBudgetBytes).toBe(192 * 2 ** 20);
  });

  // Why: without the card's limits there is no budget to pass on; the
  // trainer then shrinks to its own.
  it("passes no photo budget when the card's limits are unknown", async () => {
    const s = await stretch();
    expect(fitting(s).job).toEqual(whole(s));
  });

  /** A 1600 x 1200 stretch and a card whose photo budget is about
   *  `bytesPerPhoto` for each of its photos. */
  async function bigPhotosOnCard(bytesPerPhoto: number, frames?: number) {
    const s = await stretch(frames, { frameWidth: 1600, frameHeight: 1200 });
    const n = whole(s).photos.length;
    // The binding whose half holds that budget in the card's own bytes,
    // rounded up so the budget is not a byte short; the buffer is never the
    // limit.
    const { gpuBytesPerPixel, bytesPerPixel } = SETTINGS;
    const binding = Math.ceil(
      (2 * n * bytesPerPhoto * gpuBytesPerPixel) / bytesPerPixel,
    );
    const limits = {
      maxStorageBufferBindingSize: binding,
      maxBufferSize: 4 * binding,
    };
    return { s, limits };
  }

  // Why: a person who stands still takes hundreds of photos. A walk is not
  // refused for that: fewer of them train, spread as evenly as before, and
  // held-out ones go in the same share, or the check would eat the memory.
  it("takes fewer photos, evenly, when all of them do not fit at their smallest", async () => {
    // Room for every photo at 1600 x 1200 shrunk to about 190 px high
    // (above the 128 px the budget allows), not at the 320 x 240 floor:
    // 600,000 of the 921,600 bytes each needs there.
    const { s, limits } = await bigPhotosOnCard(600_000, 60);
    const { job, fewer } = fitting(s, limits);
    const all = whole(s);
    const share = 600_000 / (320 * 240 * 12);
    expect(job.photos.length).toBeLessThanOrEqual(all.photos.length * share);
    expect(job.photos.length).toBeGreaterThan(all.photos.length * share - 3);
    expect(job.evalFrames.length).toBeGreaterThan(0);
    const trained = job.photos.filter((p) => p.train).map((p) => p.name);
    const could = all.photos.filter((p) => p.train).map((p) => p.name);
    expect(trained[0]).toBe(could[0]);
    expect(trained.at(-1)).toBe(could.at(-1));
    expect(fewer).toEqual({
      train: trained.length,
      heldOut: job.evalFrames.length,
    });
  });

  // Why: the floor is 320 px on the LONGER side, so 1600 x 1200 photos may
  // shrink to 320 x 240. A check that put the 320 on the shorter side would
  // leave photos of this stretch out, which fits at about 280 px high.
  it("takes all photos that fit between the smallest size and a short-side 320", async () => {
    const { s, limits } = await bigPhotosOnCard(1_260_000);
    const { job, fewer } = fitting(s, limits);
    expect(fewer).toBeNull();
    expect(job.photos).toHaveLength(whole(s).photos.length);
  });

  // Why: the photos held out lie in the same memory as the trained ones, so a
  // limit on the photos has to thin both, in the share they had.
  it("trains no more photos than the settings allow, held-out ones in their share", async () => {
    const { inputs, planned } = await stretch(300);
    const { train, holdouts } = (planned satisfies PlannedWindow).window;
    expect(train.length).toBeGreaterThan(150);
    const card = jobForCard(
      inputs,
      planned,
      { ...SETTINGS, maxFrames: 150 },
      undefined,
    );
    if (card.kind !== "fits") throw new Error(card.detail);
    expect(card.job.photos.filter((p) => p.train)).toHaveLength(150);
    expect(card.job.evalFrames).toHaveLength(
      Math.floor((holdouts.length * 150) / train.length),
    );
  });
});

describe("judgeGpuRun", () => {
  // Why: the verdict goes into the saved file, where a splat that is not good
  // has to be marked, with the reason.
  it("reads the held-out sharpness against the thresholds", () => {
    const { goodHeldOutDb: good, weakHeldOutDb: weak } = SETTINGS;
    expect(judgeGpuRun(good, SETTINGS)).toEqual({
      verdict: "good",
      reasons: [],
    });
    for (const db of [good - 0.1, weak]) {
      expect(judgeGpuRun(db, SETTINGS)).toEqual({
        verdict: "weak",
        reasons: ["a little blurry"],
      });
    }
    expect(judgeGpuRun(weak - 0.1, SETTINGS)).toEqual({
      verdict: "poor",
      reasons: ["blurry"],
    });
    expect(judgeGpuRun(null, SETTINGS)).toEqual({
      verdict: "weak",
      reasons: ["no photos to check it on"],
    });
  });
});
