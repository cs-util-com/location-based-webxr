/**
 * Why these tests matter: the store is what is left of hours of training
 * after a crash. Every test here is about one way to lose or mix a finished
 * stretch: a write cut short, a late write, a damaged or newer record,
 * another plan of the same walk, another tab, a disk that does not answer
 * and is taken for an empty one.
 */
import { describe, expect, it } from "vitest";

import {
  facts,
  finishedStretch,
  keptBed,
  planOf,
  RECORDING,
  sk,
  type Tab,
} from "../test-support/kept-stretches-bed.js";
import type { KeptJob } from "./kept-job.js";
import { jobRecordKey, stretchFileKey, stretchRecordKey } from "./kept-keys.js";
import type { HandedPlan, KeptEntry } from "./kept-list.js";
import type { KeptNavigator } from "./kept-lock.js";
import { RECORD_VERSION } from "./kept-records.js";
import { keptStretches, stretchKeyOf } from "./kept-stretches.js";

type Bed = ReturnType<typeof keptBed>;

async function openIn(tab: Tab, contentKey = RECORDING): Promise<KeptJob> {
  const opened = await keptStretches(tab.nav, () => 1000).open(contentKey);
  if (opened.kind !== "open") throw new Error(`not opened: ${opened.kind}`);
  return opened.job;
}

async function entriesOf(bed: Bed): Promise<readonly KeptEntry[]> {
  const listed = await keptStretches(bed.tab().nav).list();
  return listed.kind === "listed" ? listed.entries : [];
}

/** What a plan is handed out with, its files read as text. */
async function handedOut(bed: Bed, planId: string | null) {
  const out = await keptStretches(bed.tab().nav).handOut(
    RECORDING,
    planId,
    async (plan: HandedPlan) => ({
      ...plan,
      plys: await Promise.all(plan.stretches.map((s) => s.ply.text())),
    }),
  );
  return out.kind === "done" ? out.result : out.kind;
}

/** The one stretch as a page opened afresh finds it: its splat, picture and
 *  attempt, null when it is not finished, or that it could not be read. */
async function restored(bed: Bed, key = sk(1)) {
  const job = await openIn(bed.tab());
  const record = (await job.finished([key])).get(key);
  const files = await job.files(key);
  await job.close();
  if (record === "unreadable" || files === "unreadable") return "unreadable";
  if (record === undefined || files === null) return null;
  return {
    attempt: record.attempt,
    decision: record.decision,
    ply: await files.ply.text(),
    look: (await files.look?.text()) ?? null,
  };
}

const first = {
  attempt: 1,
  decision: null,
  ply: "ply of one",
  look: "look of one",
};
const second = {
  attempt: 2,
  decision: null,
  ply: "ply of two, longer",
  look: "look of two, longer",
};
const keepFirst = (job: KeptJob) => job.keep(sk(1), finishedStretch("one"));
const keepSecond = (job: KeptJob) =>
  job.keep(sk(1), finishedStretch("two, longer", { attempt: 2 }));

/** A bed whose stretch 1 is kept with attempt 1, its tab closed. */
async function bedWithFirst(): Promise<Bed> {
  const bed = keptBed();
  const job = await openIn(bed.tab());
  await job.registerPlan(planOf(sk(1), sk(2)));
  expect(await keepFirst(job)).toBe("kept");
  await job.close();
  return bed;
}

/** How many steps a second attempt takes from the job's open on. */
async function stepsOfSecond(bed: Bed): Promise<number> {
  const tab = bed.tab();
  const job = await openIn(tab);
  await keepSecond(job);
  await job.close();
  return tab.steps.length;
}

describe("keeping a finished stretch", () => {
  it("gives it back to a page opened later: facts, splat and picture", async () => {
    const bed = await bedWithFirst();
    expect(await restored(bed)).toEqual(first);
    const job = await openIn(bed.tab());
    expect((await job.finished([sk(1), sk(2)])).get(sk(1))).toMatchObject(
      facts(),
    );
    expect((await job.finished([sk(2)])).size).toBe(0);
    expect(await job.files(sk(2))).toBeNull();
  });

  // The record makes a stretch exist, so it comes after the files it names
  // and before the old ones go.
  it("gives it back under the key made from the same photos, and no other", async () => {
    const key = await stretchKeyOf(["a.jpg", "b.jpg"], "gpu");
    const bed = keptBed();
    const job = await openIn(bed.tab());
    expect(await job.keep(key, finishedStretch("x"))).toBe("kept");
    const again = await stretchKeyOf(["a.jpg", "b.jpg"], "gpu");
    const other = await stretchKeyOf(["b.jpg", "a.jpg"], "gpu");
    expect([...(await job.finished([other, again])).keys()]).toEqual([key]);
  });

  it("writes splat, picture, record, and only then deletes the old files", async () => {
    const bed = await bedWithFirst();
    const tab = bed.tab();
    const job = await openIn(tab);
    await keepSecond(job);
    const order = tab.steps
      .filter((s) => /^(close|remove)/.test(s))
      .map((s) => s.replace(/^(\w+) .*?(\.ply|\.jpg|record)$/, "$1 $2"));
    expect(order.slice(0, 3)).toEqual([
      "close .ply",
      "close .jpg",
      "close record",
    ]);
    expect(order.slice(3).sort()).toEqual(["remove .jpg", "remove .ply"]);
    expect(await bed.keys()).toHaveLength(4);
  });

  it("leaves the old stretch or the new one after a crash at every step", async () => {
    const steps = await stepsOfSecond(await bedWithFirst());
    expect(steps).toBeGreaterThan(8);
    const seen = new Set<number | undefined>();
    for (let n = 0; n < steps; n++) {
      const bed = await bedWithFirst();
      const tab = bed.tab();
      tab.dieAt = n;
      await keepSecond(await openIn(tab));
      const found = await restored(bed);
      expect([first, second], `died at step ${n}`).toContainEqual(found);
      seen.add(typeof found === "object" ? found?.attempt : undefined);
      // What the crash left behind is gone once the job was opened again.
      expect(await bed.keys(), `died at step ${n}`).toHaveLength(4);
    }
    expect(seen).toEqual(new Set([1, 2]));
  });

  it("leaves no stretch or the whole one after a crash of the first write", async () => {
    for (let n = 0; n <= 9; n++) {
      const bed = keptBed();
      const tab = bed.tab();
      tab.dieAt = n;
      await keepFirst(await openIn(tab));
      tab.die();
      const found = await restored(bed);
      expect(found, `died at step ${n}`).toEqual(n === 9 ? first : null);
    }
  });

  it("says storage failed when a write fails, and leaves nothing of it", async () => {
    const before = await (await bedWithFirst()).keys();
    // Nine steps write the three files; a failed removal after them leaves
    // a file for the next open to clean up, and the stretch is kept.
    for (let n = 0; n < 8; n++) {
      const bed = await bedWithFirst();
      const tab = bed.tab();
      const job = await openIn(tab);
      tab.failAt = tab.steps.length + n;
      expect(await keepSecond(job), `failed at step ${n}`).toBe(
        "storage-failed",
      );
      await job.close();
      expect(await restored(bed)).toEqual(first);
      expect(await bed.keys()).toHaveLength(before.length);
    }
    // Without an earlier attempt the refused record itself is taken back:
    // an empty record left behind would read as damaged for ever.
    const bed = keptBed();
    const tab = bed.tab();
    const job = await openIn(tab);
    tab.failOf = /^write .*record$/;
    expect(await keepFirst(job)).toBe("storage-failed");
    expect(await bed.keys()).toEqual([]);
    tab.failOf = null;
    expect(await keepFirst(job)).toBe("kept");
  });

  it("keeps an attempt whose record landed although the disk reported an error", async () => {
    const bed = await bedWithFirst();
    const tab = bed.tab();
    const job = await openIn(tab);
    tab.tornOf = /record$/;
    expect(await keepSecond(job)).toBe("kept");
    await job.close();
    expect(await restored(bed)).toEqual(second);
  });

  // Only a lower number is late. A page that lost count and numbers its new
  // attempt like the kept one means the new one.
  it("lets an attempt of the same number replace the kept one", async () => {
    const bed = await bedWithFirst();
    const job = await openIn(bed.tab());
    expect(await job.keep(sk(1), finishedStretch("another"))).toBe("kept");
    await job.close();
    expect(await restored(bed)).toEqual({
      ...first,
      ply: "ply of another",
      look: "look of another",
    });
    expect(await bed.keys()).toHaveLength(4);
  });

  it("drops a late write of attempt 1 after attempt 2", async () => {
    const bed = await bedWithFirst();
    const job = await openIn(bed.tab());
    const [two, one] = await Promise.all([keepSecond(job), keepFirst(job)]);
    expect([two, one]).toEqual(["kept", "superseded"]);
    await job.close();
    expect(await restored(bed)).toEqual(second);
  });

  it("keeps attempt 1 when attempt 2 could not be written", async () => {
    const bed = keptBed();
    const tab = bed.tab();
    const job = await openIn(tab);
    tab.failOf = /^write .*\.ply$/;
    expect(await keepSecond(job)).toBe("storage-failed");
    tab.failOf = null;
    expect(await keepFirst(job)).toBe("kept");
  });

  it("refuses what it could not read back, and keeps odd numbers as unknown", async () => {
    const bed = keptBed();
    const job = await openIn(bed.tab());
    const empty = { ...finishedStretch("x"), ply: new Blob([]) };
    expect(await job.keep(sk(1), empty)).toBe("not-allowed");
    expect(await job.keep("w1", finishedStretch("x"))).toBe("not-allowed");
    const failed = finishedStretch("x", { outcome: "failed" as "finished" });
    expect(await job.keep(sk(1), failed)).toBe("not-allowed");
    expect(await bed.keys()).toEqual([]);
    // An hour of training is not lost for a number that is not one.
    const odd = finishedStretch("x", {
      metrics: { atCameraDb: 20, heldOutDb: Number.NaN, photosUsed: 3 },
      trainingS: Number.NaN,
    });
    expect(await job.keep(sk(1), odd)).toBe("kept");
    const odder = finishedStretch("x", {
      metrics: { atCameraDb: Infinity, heldOutDb: 1, photosUsed: 3 },
    });
    expect(await job.keep(sk(2), odder)).toBe("kept");
    const found = await job.finished([sk(1), sk(2)]);
    expect(found.get(sk(1))).toMatchObject({
      metrics: { atCameraDb: 20, heldOutDb: null, photosUsed: 3 },
      trainingS: null,
    });
    expect(found.get(sk(2))).toMatchObject({ metrics: null });
    // Any other number is needed to place or count the stretch.
    for (const over of [
      { index: Number.NaN },
      { fromM: Number.NaN },
      { toM: Infinity },
      { frames: Number.NaN },
      { attempt: Number.NaN },
      { metrics: { atCameraDb: 20, heldOutDb: 1, photosUsed: Number.NaN } },
    ]) {
      const bad = finishedStretch("x", over);
      expect(await job.keep(sk(3), bad)).toBe("not-allowed");
    }
  });

  it("keeps a stretch without a picture", async () => {
    const bed = keptBed();
    const job = await openIn(bed.tab());
    await job.keep(sk(1), { ...finishedStretch("one"), look: null });
    await job.close();
    expect(await restored(bed)).toEqual({ ...first, look: null });
  });
});

describe("a decision", () => {
  it("made during the write lands after it, and never creates a record", async () => {
    const bed = keptBed();
    const tab = bed.tab();
    const job = await openIn(tab);
    tab.holdOf = /^write .*\.ply$/;
    const kept = keepFirst(job);
    const decided = job.decide(sk(1), 1, "discard");
    await expect.poll(() => tab.steps.at(-1)).toMatch(/^write .*\.ply$/);
    expect((await bed.keys()).some((k) => k.endsWith("record"))).toBe(false);
    tab.release();
    expect([await kept, await decided]).toEqual(["kept", "kept"]);
    await job.close();
    expect(await restored(bed)).toEqual({ ...first, decision: "discard" });
  });

  it("on a stretch whose write failed changes nothing", async () => {
    const bed = keptBed();
    const tab = bed.tab();
    const job = await openIn(tab);
    tab.failOf = /^write .*\.jpg$/;
    const kept = keepFirst(job);
    const decided = job.decide(sk(1), 1, "keep");
    expect([await kept, await decided]).toEqual([
      "storage-failed",
      "not-allowed",
    ]);
    expect(await bed.keys()).toEqual([]);
  });

  // "Discard" said of the second attempt must not throw away the first,
  // which is the one still kept when the second's write failed.
  it("touches only the attempt it was made on", async () => {
    const bed = await bedWithFirst();
    const job = await openIn(bed.tab());
    expect(await job.decide(sk(1), 2, "discard")).toBe("not-allowed");
    await keepSecond(job);
    expect(await job.decide(sk(1), 1, "discard")).toBe("superseded");
    await job.close();
    expect(await restored(bed)).toEqual(second);
  });

  it("that cannot be written says so and leaves the old one", async () => {
    const bed = await bedWithFirst();
    const tab = bed.tab();
    const job = await openIn(tab);
    tab.failOf = /^write/;
    expect(await job.decide(sk(1), 1, "keep")).toBe("storage-failed");
    await job.close();
    expect(await restored(bed)).toEqual(first);
  });
});

describe("a plan", () => {
  it("is handed out with its walked line, the break kept", async () => {
    const bed = await bedWithFirst();
    const [entry] = await entriesOf(bed);
    expect(entry).toMatchObject({
      contentKey: RECORDING,
      state: "free",
      name: "walk.zip",
      startedAt: 1000,
      finished: 1,
      planned: 2,
    });
    const out = await handedOut(bed, entry?.planId ?? null);
    expect(out).toMatchObject({
      name: "walk.zip",
      census: planOf().census,
      planned: 2,
      line: planOf().line,
      plys: ["ply of one"],
    });
  });

  it("is registered without a line that holds a number that is not finite", async () => {
    const bed = keptBed();
    const job = await openIn(bed.tab());
    const point = { position: [0, 0, 0], look: [0, 0, -1] } as const;
    const bad = { ...planOf(sk(1)), line: [[{ ...point, atM: Number.NaN }]] };
    expect(await job.registerPlan(bad)).toBe("kept-without-line");
    await job.close();
    const [entry] = await entriesOf(bed);
    expect(await handedOut(bed, entry?.planId ?? null)).toMatchObject({
      line: null,
      planned: 1,
    });
    // A later good line is taken, and a later bad one does not undo it.
    const again = await openIn(bed.tab());
    expect(await again.registerPlan(planOf(sk(1)))).toBe("kept");
    expect(await again.registerPlan(bad)).toBe("kept-without-line");
    await again.close();
    expect(await handedOut(bed, entry?.planId ?? null)).toMatchObject({
      line: planOf().line,
    });
  });

  it("is one plan when training starts again, two when the cut changed", async () => {
    const bed = await bedWithFirst();
    const job = await openIn(bed.tab());
    await job.registerPlan(planOf(sk(1), sk(2)));
    await job.registerPlan(planOf(sk(3), sk(2)));
    await job.keep(sk(3), finishedStretch("three", { index: 0 }));
    await job.close();
    const entries = await entriesOf(bed);
    expect(entries.map((e) => [e.finished, e.planned])).toEqual([
      [1, 2],
      [1, 2],
    ]);
    // Both plans have a first stretch; neither touched the other's.
    const outs = [];
    for (const e of entries) outs.push(await handedOut(bed, e.planId));
    expect(outs).toMatchObject([
      { plys: ["ply of one"] },
      { plys: ["ply of three"] },
    ]);
  });

  // An optional field a later page adds to a plan without a new version
  // must survive this page starting the same plan's training again.
  it("keeps the fields it does not know when its training starts again", async () => {
    const bed = await bedWithFirst();
    const key = jobRecordKey(RECORDING);
    const record = JSON.parse((await bed.text(key)) ?? "") as {
      plans: object[];
    };
    const plans = record.plans.map((p) => ({ ...p, addedLater: "x" }));
    await bed.write(key, JSON.stringify({ ...record, addedToo: 1, plans }));
    const job = await openIn(bed.tab());
    expect(await job.registerPlan(planOf(sk(1), sk(2)))).toBe("kept");
    await job.close();
    expect(JSON.parse((await bed.text(key)) ?? "")).toMatchObject({
      addedToo: 1,
      plans: [{ addedLater: "x", stretches: [sk(1), sk(2)] }],
    });
  });

  it("is refused when it names no stretch or something that is no key", async () => {
    const job = await openIn(keptBed().tab());
    expect(await job.registerPlan(planOf())).toBe("not-allowed");
    expect(await job.registerPlan(planOf("w1"))).toBe("not-allowed");
  });

  it("that cannot be written says so, and leaves no torn record", async () => {
    const bed = keptBed();
    const tab = bed.tab();
    const job = await openIn(tab);
    tab.failOf = /^write/;
    expect(await job.registerPlan(planOf(sk(1)))).toBe("storage-failed");
    expect(await bed.keys()).toEqual([]);
  });
});

describe("records that cannot be used", () => {
  it("a damaged job record hides no stretch, also after a new plan", async () => {
    const bed = await bedWithFirst();
    await bed.write(jobRecordKey(RECORDING), "{ torn");
    expect(await entriesOf(bed)).toMatchObject([
      { planId: null, name: null, finished: 1, planned: null },
    ]);
    const job = await openIn(bed.tab());
    expect(await job.registerPlan(planOf(sk(2)))).toBe("kept");
    await job.close();
    expect(await entriesOf(bed)).toMatchObject([
      { finished: 0, planned: 1 },
      { planId: null, finished: 1, planned: null },
    ]);
    expect(await handedOut(bed, null)).toMatchObject({
      plys: ["ply of one"],
      line: null,
      planned: null,
    });
  });

  it("a damaged stretch record counts as not finished and keeps its files", async () => {
    const bed = await bedWithFirst();
    const files = await bed.keys();
    await bed.write(stretchRecordKey(RECORDING, sk(1)), "{ torn");
    expect(await restored(bed)).toBeNull();
    expect(await bed.keys()).toEqual(files);
    // Trained again (the page counts from 1), it replaces the damaged one
    // and only then takes its files away.
    const tab = bed.tab();
    const job = await openIn(tab);
    tab.failOf = /^write .*record$/;
    expect(await keepFirst(job)).toBe("storage-failed");
    expect(await bed.keys()).toEqual(files);
    tab.failOf = null;
    expect(await keepFirst(job)).toBe("kept");
    await job.close();
    expect(await restored(bed)).toEqual(first);
    expect(await bed.keys()).toHaveLength(files.length);
  });

  // It may be a newer page's: what cannot be judged is not replaced.
  it("a record the disk will not give is not replaced, nor its files cleaned up", async () => {
    const bed = await bedWithFirst();
    const before = await bed.keys();
    const tab = bed.tab();
    const job = await openIn(tab);
    tab.unreadable = /(record|job)$/;
    expect(await keepSecond(job)).toBe("storage-failed");
    expect(await job.registerPlan(planOf(sk(5)))).toBe("storage-failed");
    await job.close();
    expect(await bed.keys()).toEqual(before);
    expect(await restored(bed)).toEqual(first);
  });

  it("stretches no plan names are handed out along the walk", async () => {
    const bed = keptBed();
    const job = await openIn(bed.tab());
    await job.keep(sk(1), finishedStretch("far", { index: 7 }));
    await job.keep(sk(2), finishedStretch("near", { index: 3 }));
    await job.close();
    expect(await handedOut(bed, null)).toMatchObject({
      plys: ["ply of near", "ply of far"],
    });
  });

  it("a splat of another size than its record is not finished, and is replaced by any attempt", async () => {
    const bed = await bedWithFirst();
    const second = await openIn(bed.tab());
    await keepSecond(second);
    await second.close();
    const ply = (await bed.keys()).find((k) => k.endsWith(".ply")) ?? "";
    await bed.write(ply, "ply of tw");
    expect(await restored(bed)).toBeNull();
    expect((await entriesOf(bed))[0]?.finished).toBe(0);
    const job = await openIn(bed.tab());
    expect(await keepFirst(job)).toBe("kept");
    await job.close();
    expect(await restored(bed)).toEqual(first);
  });

  it("a picture of another size is left out, the stretch stays", async () => {
    const bed = await bedWithFirst();
    const look = (await bed.keys()).find((k) => k.endsWith(".jpg")) ?? "";
    await bed.write(look, "torn");
    expect(await restored(bed)).toEqual({ ...first, look: null });
  });

  const newer = JSON.stringify({ version: RECORD_VERSION + 1 });
  it.each([
    ["the job's record", jobRecordKey(RECORDING)],
    ["a stretch's record", stretchRecordKey(RECORDING, sk(2))],
  ])(
    "a newer version of %s closes the whole job to this page",
    async (_, key) => {
      const bed = await bedWithFirst();
      await bed.write(key, newer);
      // Something a clean-up would take away.
      await bed.write(stretchFileKey(RECORDING, sk(3), "left.ply"), "left");
      const before = await bed.keys();
      const kept = keptStretches(bed.tab().nav);
      expect(await kept.open(RECORDING)).toEqual({ kind: "newer" });
      expect(await kept.remove(RECORDING)).toBe("newer");
      expect(await handedOut(bed, null)).toBe("newer");
      const entries = await entriesOf(bed);
      expect(entries).toMatchObject([{ state: "newer", finished: 0 }]);
      expect(await bed.keys()).toEqual(before);
      expect(await bed.text(key)).toBe(newer);
      // The refusal let the lock go: another recording's job is open to it.
      expect((await kept.open("local-file:other")).kind).toBe("open");
      expect((await kept.open(RECORDING)).kind).toBe("newer");
    },
  );

  it("a record of an older version nobody reads any more is never replaced", async () => {
    const bed = await bedWithFirst();
    const older = JSON.stringify({ version: RECORD_VERSION - 1 });
    await bed.write(stretchRecordKey(RECORDING, sk(1)), older);
    await bed.write(jobRecordKey(RECORDING), older);
    const before = await bed.keys();
    const job = await openIn(bed.tab());
    expect(await keepFirst(job)).toBe("not-allowed");
    expect(await job.registerPlan(planOf(sk(1)))).toBe("not-allowed");
    await job.close();
    expect(await bed.keys()).toEqual(before);
  });
});

describe("opening and closing a job", () => {
  // Kept under "a/b", old files would never be cleaned up, and the list
  // would show the job as "a": deleting that entry would delete another's.
  it.each(["", "a/b", "/", `${RECORDING}/`])(
    "takes no job under the content key %j, and writes nothing",
    async (contentKey) => {
      const bed = await bedWithFirst();
      const before = await bed.keys();
      const tab = bed.tab();
      const kept = keptStretches(tab.nav);
      expect(await kept.open(contentKey)).toEqual({ kind: "unavailable" });
      expect(
        await kept.handOut(contentKey, null, () => Promise.resolve(1)),
      ).toEqual({ kind: "unavailable" });
      expect(await kept.remove(contentKey)).toBe("unavailable");
      expect(tab.steps).toEqual([]);
      expect(await bed.keys()).toEqual(before);
    },
  );

  it("cleans up what a crash left, before the first write and never beside one", async () => {
    const bed = await bedWithFirst();
    const orphan = stretchFileKey(RECORDING, sk(2), "left.ply");
    const unnamed = stretchFileKey(RECORDING, sk(1), "left.jpg");
    const foreign = `${RECORDING}/notes.txt`;
    for (const key of [orphan, unnamed, foreign]) await bed.write(key, "left");
    const tab = bed.tab();
    tab.holdOf = /^remove/;
    const job = await openIn(tab);
    const kept = job.keep(sk(2), finishedStretch("two"));
    await expect.poll(() => tab.steps).toHaveLength(1);
    expect(tab.steps.every((s) => s.startsWith("remove"))).toBe(true);
    tab.release();
    expect(await kept).toBe("kept");
    const keys = await bed.keys();
    expect(keys).toContain(foreign);
    expect(keys).not.toContain(orphan);
    expect(keys).not.toContain(unnamed);
    await job.close();
    expect(await restored(bed, sk(2))).toMatchObject({ ply: "ply of two" });
  });

  it("asked for between a splat's write and its record's, leaves the attempt whole", async () => {
    const bed = keptBed();
    const tab = bed.tab();
    const job = await openIn(tab);
    tab.holdOf = /^create .*record$/;
    const kept = keepFirst(job);
    await expect.poll(() => tab.steps.at(-1)).toMatch(/record$/);
    // The splat has no record now: to a clean-up it is a leftover.
    const other = bed.tab();
    expect(await keptStretches(other.nav).open(RECORDING)).toEqual({
      kind: "held",
    });
    expect(await keptStretches(tab.nav).open(RECORDING)).toEqual({
      kind: "held",
    });
    expect(other.steps).toEqual([]);
    tab.release();
    expect(await kept).toBe("kept");
    await job.close();
    expect(await restored(bed)).toEqual(first);
  });

  it("waits for the running write, then lets the job go and takes nothing more", async () => {
    const bed = keptBed();
    const tab = bed.tab();
    const job = await openIn(tab);
    await job.registerPlan(planOf(sk(1)));
    tab.holdOf = /^close .*\.ply$/;
    const kept = keepFirst(job);
    await expect.poll(() => tab.steps.at(-1)).toMatch(/^close .*\.ply$/);
    let closed = false;
    const closing = job.close().then(() => (closed = true));
    expect(await keepSecond(job)).toBe("not-allowed");
    expect(await job.decide(sk(1), 1, "keep")).toBe("not-allowed");
    expect(await job.registerPlan(planOf(sk(1)))).toBe("not-allowed");
    // It did not look, so it does not say that nothing was ever kept.
    expect((await job.finished([sk(1)])).get(sk(1))).toBe("unreadable");
    expect(await job.files(sk(1))).toBe("unreadable");
    expect(closed).toBe(false);
    expect((await entriesOf(bed))[0]?.state).toBe("held");
    tab.release();
    await closing;
    expect(await kept).toBe("kept");
    await job.close();
    // The same tab may save and delete it from the list at once.
    const kept2 = keptStretches(tab.nav);
    const [entry] = await entriesOf(bed);
    expect(entry).toMatchObject({ state: "free", finished: 1 });
    expect(await handedOut(bed, entry?.planId ?? null)).toMatchObject({
      plys: ["ply of one"],
    });
    expect(await kept2.remove(RECORDING)).toBe("deleted");
    expect(await bed.keys()).toEqual([]);
  });

  it("says when there is no storage or no locks, and never throws", async () => {
    const { nav } = keptBed().tab();
    const blocked: KeptNavigator = {
      ...nav,
      storage: { getDirectory: () => Promise.reject(new Error("blocked")) },
    };
    // Without locks two tabs could write one job, so nothing is kept.
    const lockless: KeptNavigator = { ...nav, locks: undefined };
    for (const poor of [{}, blocked, lockless]) {
      const kept = keptStretches(poor);
      expect(await kept.open(RECORDING)).toEqual({ kind: "unavailable" });
      expect(await kept.list()).toEqual({ kind: "unavailable" });
      expect(await kept.remove(RECORDING)).toBe("unavailable");
      expect(
        await kept.handOut(RECORDING, null, () => Promise.resolve(1)),
      ).toEqual({ kind: "unavailable" });
    }
  });

  it("answers, and does not throw, once the disk is gone", async () => {
    const tab = keptBed().tab();
    const job = await openIn(tab);
    tab.die();
    expect(await keepFirst(job)).toBe("storage-failed");
    expect(await job.registerPlan(planOf(sk(1)))).toBe("storage-failed");
    expect((await job.finished([sk(1)])).get(sk(1))).toBe("unreadable");
    expect(await job.files(sk(1))).toBe("unreadable");
    await job.close();
  });

  // "Open in another tab" would send a person looking for a tab that does
  // not exist, and the page would wait for it.
  it("says unavailable, not held, when the browser refuses the lock request", async () => {
    const { nav } = keptBed().tab();
    const refusing = {
      ...nav.locks,
      request: () => Promise.reject(new DOMException("no", "SecurityError")),
    } as unknown as NonNullable<KeptNavigator["locks"]>;
    const kept = keptStretches({ ...nav, locks: refusing });
    expect(await kept.open(RECORDING)).toEqual({ kind: "unavailable" });
    expect(await kept.remove(RECORDING)).toBe("unavailable");
    expect(
      await kept.handOut(RECORDING, null, () => Promise.resolve(1)),
    ).toEqual({ kind: "unavailable" });
  });
});

/** Runs `use` once for every look at the disk it takes, that look failing,
 *  on a bed of its own each time; says how many there were. */
async function eachLookFailing(
  makeBed: () => Promise<Bed>,
  use: (bed: Bed, tab: Tab, n: number) => Promise<void>,
): Promise<number> {
  for (let n = 0; ; n++) {
    const bed = await makeBed();
    const tab = bed.tab();
    tab.failLookAt = n;
    await use(bed, tab, n);
    if (tab.looks.length <= n) return n;
  }
}

/** A bed whose stretch 1 is kept with attempt 2, and a second plan. */
async function bedWithSecond(): Promise<Bed> {
  const bed = await bedWithFirst();
  const job = await openIn(bed.tab());
  await job.registerPlan(planOf(sk(3)));
  expect(await keepSecond(job)).toBe("kept");
  await job.close();
  return bed;
}

// "Could not be read" is never "not there": nothing is deleted or written
// over because a read or a listing failed, and nobody is told that a kept
// stretch was never kept.
describe("a disk that does not answer", () => {
  const leftover = stretchFileKey(RECORDING, sk(4), "left.ply");
  const newer = JSON.stringify({ version: RECORD_VERSION + 1 });

  it("lets no late attempt 1 replace an attempt 2 whose splat could not be read", async () => {
    const bed = await bedWithSecond();
    const before = await bed.keys();
    const tab = bed.tab();
    const job = await openIn(tab);
    tab.unreadable = /\.ply$/;
    expect(await keepFirst(job)).toBe("storage-failed");
    tab.unreadable = null;
    expect(await keepFirst(job)).toBe("superseded");
    await job.close();
    expect(await bed.keys()).toEqual(before);
    expect(await restored(bed)).toEqual(second);
  });

  it.each([
    ["any look", /./, null],
    ["records and listings", /^list$|(record|job)$/, null],
    ["the text of the records", null, /(record|job)$/],
  ])("costs nothing that was kept: %s", async (_, looks, texts) => {
    const bed = await bedWithSecond();
    await bed.write(leftover, "left");
    const before = await bed.keys();
    const record = await bed.text(jobRecordKey(RECORDING));
    const tab = bed.tab();
    const fail = (): void => {
      tab.failLookOf = looks;
      tab.garbled = texts;
    };
    fail();
    const kept = keptStretches(tab.nav);
    expect(await kept.open(RECORDING)).toEqual({ kind: "unreadable" });
    tab.failLookOf = null;
    tab.garbled = null;
    // It let the job go. This time the disk fails right after the open, so
    // the clean-up meets it as well.
    const job = await openIn(tab);
    fail();
    expect(await job.registerPlan(planOf(sk(5)))).toBe("storage-failed");
    expect(await keepFirst(job)).toBe("storage-failed");
    expect(await job.decide(sk(1), 2, "discard")).toBe("storage-failed");
    expect(await job.finished([sk(1)])).toEqual(
      new Map([[sk(1), "unreadable"]]),
    );
    expect(await job.files(sk(1))).toBe("unreadable");
    await job.close();
    expect(await bed.keys()).toEqual(before);
    expect(await bed.text(jobRecordKey(RECORDING))).toBe(record);
    expect(await restored(bed)).toEqual(second);
  });

  // The old attempt's files and the new one's both stay: which of them the
  // record names is not known.
  it("takes no file back while it cannot tell which record landed", async () => {
    for (const makeBed of [bedWithFirst, () => Promise.resolve(keptBed())]) {
      const said = new Map<string, unknown>();
      const looks = await eachLookFailing(makeBed, async (bed, tab) => {
        const n = tab.failLookAt ?? 0;
        tab.failLookAt = null;
        const job = await openIn(tab);
        await job.finished([]);
        tab.looks.length = 0;
        tab.failLookAt = n;
        tab.tornOf = /record$/;
        const outcome = await keepSecond(job);
        await job.close();
        const found = await restored(bed);
        said.set(`${outcome} ${JSON.stringify(found)}`, null);
        const promised = outcome === "kept" ? found : second;
        expect(promised, `look ${n}`).toEqual(second);
      });
      expect(looks).toBeGreaterThan(2);
      // The write that landed, reported an error and could not be read back.
      expect([...said.keys()]).toContain(
        `storage-failed ${JSON.stringify(second)}`,
      );
      const attempts = [...said.keys()].filter((s) => s.endsWith("null"));
      // Null only where nothing was kept before and nothing was written.
      expect(attempts.length).toBe(makeBed === bedWithFirst ? 0 : 1);
    }
  });

  it("leaves a leftover beside a job record it cannot read, and writes nothing there", async () => {
    const bed = await bedWithFirst();
    await bed.write(leftover, "left");
    const before = await bed.keys();
    const tab = bed.tab();
    const job = await openIn(tab);
    tab.unreadable = /job$/;
    expect(await job.keep(sk(2), finishedStretch("x"))).toBe("storage-failed");
    expect(await job.decide(sk(1), 1, "keep")).toBe("storage-failed");
    await job.close();
    expect(await bed.keys()).toEqual(before);
    // The next open, with the record readable, sorts it out.
    expect(await restored(bed)).toEqual(first);
    expect(await bed.keys()).not.toContain(leftover);
  });

  it.each([
    ["the job's record", jobRecordKey(RECORDING)],
    ["a stretch's record", stretchRecordKey(RECORDING, sk(2))],
  ])(
    "leaves a job alone when %s is newer, whichever read fails",
    async (_, key) => {
      const kinds = new Set<string>();
      const outcomes = new Set<string>();
      const answers = new Set<unknown>();
      const ofStretch = key.endsWith("record");
      await eachLookFailing(
        async () => {
          const bed = await bedWithFirst();
          await bed.write(key, newer);
          await bed.write(leftover, "left");
          return bed;
        },
        async (bed, tab, n) => {
          const before = await bed.keys();
          const opened = await keptStretches(tab.nav).open(RECORDING);
          kinds.add(opened.kind);
          if (opened.kind === "open") {
            const { job } = opened;
            outcomes.add(await job.keep(sk(2), finishedStretch("x")));
            answers.add((await job.finished([sk(2)])).get(sk(2)));
            await job.close();
          }
          expect(await bed.keys(), `look ${n}`).toEqual(before);
          expect(await bed.text(key)).toBe(newer);
        },
      );
      expect(kinds).toEqual(
        new Set(["newer", "unreadable", ...(ofStretch ? ["open"] : [])]),
      );
      expect([...outcomes]).toEqual(ofStretch ? ["not-allowed"] : []);
      expect([...answers]).toEqual(ofStretch ? ["unreadable"] : []);
    },
  );

  it("writes nothing into an open job whose record turns out to be newer", async () => {
    const bed = await bedWithFirst();
    await bed.write(leftover, "left");
    const before = await bed.keys();
    const job = await openIn(bed.tab());
    await bed.write(jobRecordKey(RECORDING), newer);
    expect(await job.keep(sk(2), finishedStretch("x"))).toBe("not-allowed");
    expect(await job.decide(sk(1), 1, "keep")).toBe("not-allowed");
    expect(await job.registerPlan(planOf(sk(1)))).toBe("not-allowed");
    await job.close();
    expect(await bed.keys()).toEqual(before);
    expect(await bed.text(jobRecordKey(RECORDING))).toBe(newer);
  });

  it("is never an empty list, a missing plan or a deleted job", async () => {
    const bed = await bedWithFirst();
    const [entry] = await entriesOf(bed);
    expect(entry?.unreadable).toBe(false);
    const planId = entry?.planId ?? null;
    const before = await bed.keys();
    const tab = bed.tab();
    tab.failLookOf = /^list$/;
    const kept = keptStretches(tab.nav);
    expect(await kept.list()).toEqual({ kind: "unavailable" });
    expect(
      await kept.handOut(RECORDING, planId, () => Promise.resolve(1)),
    ).toEqual({ kind: "unavailable" });
    expect(await kept.remove(RECORDING)).toBe("storage-failed");
    expect(await bed.keys()).toEqual(before);
  });

  it("shows in the list and in what is handed out, whichever read fails", async () => {
    await eachLookFailing(bedWithFirst, async (_, tab, n) => {
      const listed = await keptStretches(tab.nav).list();
      if (listed.kind === "unavailable") return;
      const [entry] = listed.entries;
      expect(
        entry?.unreadable === true || entry?.finished === 1,
        `look ${n}`,
      ).toBe(true);
    });
    const id = (await entriesOf(await bedWithFirst()))[0]?.planId;
    expect(id).toBeTypeOf("string");
    await eachLookFailing(bedWithFirst, async (bed, tab, n) => {
      const planId = (await entriesOf(bed))[0]?.planId ?? null;
      const out = await keptStretches(tab.nav).handOut(
        RECORDING,
        planId,
        (plan) =>
          Promise.resolve(
            plan.unreadable ||
              (plan.stretches.length === 1 &&
                plan.stretches[0]?.look !== null &&
                plan.line !== null),
          ),
      );
      expect(
        [{ kind: "unavailable" }, { kind: "done", result: true }],
        `look ${n}`,
      ).toContainEqual(out);
    });
  });

  it("does not hide a stretch no plan names, nor a picture", async () => {
    const bed = await bedWithFirst();
    const job = await openIn(bed.tab());
    await job.keep(sk(9), finishedStretch("other"));
    await job.close();
    const tab = bed.tab();
    tab.unreadable = new RegExp(`${sk(9)}/record$`);
    const listed = await keptStretches(tab.nav).list();
    expect(listed).toMatchObject({
      entries: [
        { finished: 1, unreadable: false },
        { planId: null, finished: 0, unreadable: true },
      ],
    });
    tab.unreadable = /\.jpg$/;
    const files = await (await openIn(tab)).files(sk(1));
    expect(files).toMatchObject({ look: null, lookUnreadable: true });
  });

  // A record that cannot be read may be a newer page's.
  it("says deleted only when all is gone, and deletes no job it cannot judge", async () => {
    const said = new Set<string>();
    await eachLookFailing(bedWithSecond, async (bed, tab, n) => {
      const before = await bed.keys();
      const outcome = await keptStretches(tab.nav).remove(RECORDING);
      said.add(outcome);
      const after = await bed.keys();
      expect(outcome === "deleted" ? after : [], `look ${n}`).toEqual([]);
      // A record's size is read first, and its loss costs nothing; when the
      // record itself could not be judged, all of the job stays.
      const unjudged =
        /(record|job)$/.test(tab.looks[n] ?? "") && after.length > 0;
      expect(unjudged ? after : before, `look ${n}`).toEqual(before);
    });
    expect(said).toEqual(new Set(["deleted", "storage-failed"]));
    // A splat the disk would not delete, and the check of what is left fails.
    await eachLookFailing(bedWithSecond, async (_bed, tab, n) => {
      tab.failOf = /^remove .*ply$/;
      const outcome = await keptStretches(tab.nav).remove(RECORDING);
      expect(outcome, `look ${n}`).toBe("storage-failed");
    });
    const bed = await bedWithSecond();
    const before = await bed.keys();
    for (const unreadable of [/job$/, /record$/]) {
      const tab = bed.tab();
      tab.unreadable = unreadable;
      expect(await keptStretches(tab.nav).remove(RECORDING)).toBe(
        "storage-failed",
      );
      expect(await bed.keys()).toEqual(before);
    }
  });
});

describe("the list", () => {
  it("counts bytes per plan and for the whole job", async () => {
    const bed = await bedWithFirst();
    const job = await openIn(bed.tab());
    await job.keep(sk(9), finishedStretch("other"));
    await job.close();
    const [plan, other] = await entriesOf(bed);
    const sizes = new Map<string, number>();
    for (const key of await bed.keys()) {
      sizes.set(key, (await bed.text(key))?.length ?? 0);
    }
    const sum = (has: string) =>
      [...sizes].reduce((n, [k, v]) => n + (k.includes(has) ? v : 0), 0);
    expect(plan?.bytes).toBe(sum(sk(1)));
    expect(other).toMatchObject({
      planId: null,
      finished: 1,
      bytes: sum(sk(9)),
    });
    expect(plan?.jobBytes).toBe(sum(RECORDING));
    expect(other?.jobBytes).toBe(plan?.jobBytes);
  });

  it("keeps recordings apart, and shows leftovers so they can be deleted", async () => {
    const bed = await bedWithFirst();
    await bed.write(stretchFileKey("local-file:b", sk(1), "left.ply"), "left");
    const entries = await entriesOf(bed);
    expect(entries).toHaveLength(2);
    expect(entries.find((e) => e.contentKey === "local-file:b")).toMatchObject({
      planId: null,
      finished: 0,
      bytes: 4,
      jobBytes: 4,
    });
    const kept = keptStretches(bed.tab().nav);
    expect(await kept.remove("local-file:b")).toBe("deleted");
    expect(await entriesOf(bed)).toHaveLength(1);
    expect(await restored(bed)).toEqual(first);
  });

  // A tab turned away while another only looks would train for an hour and
  // keep nothing.
  it("turns nobody away while it is being read", async () => {
    const bed = await bedWithFirst();
    const [listed, opened] = await Promise.all([
      keptStretches(bed.tab().nav).list(),
      keptStretches(bed.tab().nav).open(RECORDING),
    ]);
    expect([listed.kind, opened.kind]).toEqual(["listed", "open"]);
  });

  it("holds the job while a plan is being saved, and lets go when the save throws", async () => {
    const bed = await bedWithFirst();
    const kept = keptStretches(bed.tab().nav);
    const [entry] = await entriesOf(bed);
    const seen = await kept.handOut(
      RECORDING,
      entry?.planId ?? null,
      async () => [
        await keptStretches(bed.tab().nav).remove(RECORDING),
        (await keptStretches(bed.tab().nav).open(RECORDING)).kind,
      ],
    );
    expect(seen).toEqual({ kind: "done", result: ["held", "held"] });
    // The save's own error is the caller's to say.
    await expect(
      kept.handOut(RECORDING, null, () => Promise.reject(new Error("no disk"))),
    ).rejects.toThrow("no disk");
    expect(await kept.remove(RECORDING)).toBe("deleted");
    expect(
      await kept.handOut(RECORDING, "gone", () => Promise.resolve(1)),
    ).toEqual({ kind: "missing" });
  });

  it("says when a delete did not take everything, and the rest can be deleted again", async () => {
    const bed = await bedWithFirst();
    const tab = bed.tab();
    tab.failOf = /^remove .*\.ply$/;
    const kept = keptStretches(tab.nav);
    expect(await kept.remove(RECORDING)).toBe("storage-failed");
    // The entry keeps its name until everything else is gone.
    expect(await entriesOf(bed)).toMatchObject([
      { name: "walk.zip", finished: 0, planned: 2 },
    ]);
    tab.failOf = null;
    expect(await kept.remove(RECORDING)).toBe("deleted");
    expect(await bed.keys()).toEqual([]);
  });
});
