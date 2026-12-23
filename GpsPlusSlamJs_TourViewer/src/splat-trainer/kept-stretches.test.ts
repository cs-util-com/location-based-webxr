/**
 * Why these tests matter: the store is what is left of hours of training
 * after a crash. Every test here is about one way to lose or mix a finished
 * stretch: a write cut short, a late write, a damaged or newer record,
 * another plan of the same walk, another tab.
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
import { keptStretches } from "./kept-stretches.js";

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
 *  attempt, or null when it is not finished. */
async function restored(bed: Bed, key = sk(1)) {
  const job = await openIn(bed.tab());
  const record = (await job.finished([key])).get(key);
  const files = await job.files(key);
  await job.close();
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
      seen.add(found?.attempt);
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
    expect(found.get(sk(2))?.metrics).toBeNull();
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
    const bad = { ...planOf(sk(1)), line: [[[0, Number.NaN, 0]]] } as const;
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
    tab.unreadable = /(record|job)$/;
    const job = await openIn(tab);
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
    expect((await restored(bed, sk(2)))?.ply).toBe("ply of two");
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
    expect((await job.finished([sk(1)])).size).toBe(0);
    expect(await job.files(sk(1))).toBeNull();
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
    expect((await job.finished([sk(1)])).size).toBe(0);
    expect(await job.files(sk(1))).toBeNull();
    await job.close();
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
