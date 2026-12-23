/**
 * One recording's job while the page works on it: registers plans, keeps
 * finished stretches and the person's decisions, and gives them back. All
 * of it runs in one queue, one step at a time, so no two writes overlap and
 * nothing is read half-way through one. The disk is the only truth: each
 * step reads the record it is about to change.
 *
 * @see kept-job.ts.md
 */

import type { DraftFileStore } from "gps-plus-slam-app-framework/storage";

import {
  filesOf,
  type OnDisk,
  readJob,
  readJobRecord,
  readStretchRecord,
  type StretchFiles,
} from "./kept-files.js";
import {
  isStretchKey,
  jobPrefix,
  jobRecordKey,
  parseStretchFile,
  stretchFileKey,
  stretchRecordKey,
} from "./kept-keys.js";
import { type KeptNavigator, takeJob } from "./kept-lock.js";
import {
  isWalkedLine,
  JOB_READERS,
  type JobRecord,
  judgeRecord,
  type KeptPlan,
  RECORD_VERSION,
  STRETCH_READERS,
  type StretchFacts,
  type StretchRecord,
  type WalkedLine,
} from "./kept-records.js";

/** What became of a write. `superseded`: a newer attempt is kept already.
 *  `not-allowed`: the job is closed, the input is none this module could
 *  read back, or what lies there must not be replaced. */
type KeepOutcome = "kept" | "storage-failed" | "superseded" | "not-allowed";

/** What the page knows of a run as its training starts. */
interface PlanToKeep {
  /** The recording's file name. */
  readonly name: string;
  readonly census: JobRecord["census"];
  /** The keys of the plan's stretches, along the walk. */
  readonly stretches: readonly string[];
  /** The walked line of the whole recording, about a point per metre. */
  readonly line: WalkedLine;
}

export interface FinishedStretch {
  readonly ply: Blob;
  readonly look: Blob | null;
  readonly facts: StretchFacts;
}

/** The step's answer when the disk must not be written over, else null. */
function refusalOf(found: OnDisk<unknown>): KeepOutcome | null {
  if (found.kind === "unreadable") return "storage-failed";
  return found.kind === "newer" || found.kind === "older"
    ? "not-allowed"
    : null;
}

const finiteOrNull = (x: number | null): number | null =>
  x !== null && Number.isFinite(x) ? x : null;

/** JSON has no number that is not finite: such a one is kept as unknown,
 *  so that it costs the number and not the stretch. */
function storable(facts: StretchFacts): StretchFacts {
  const { metrics } = facts;
  return {
    ...facts,
    trainingS: finiteOrNull(facts.trainingS),
    metrics:
      metrics === null || !Number.isFinite(metrics.atCameraDb)
        ? null
        : { ...metrics, heldOutDb: finiteOrNull(metrics.heldOutDb) },
  };
}

/** `record` as text, or null when it would not read back as a record. */
function textOf(
  record: JobRecord | StretchRecord,
  readers: typeof JOB_READERS | typeof STRETCH_READERS,
): string | null {
  const text = JSON.stringify(record);
  return judgeRecord<unknown>(text, readers).kind === "ok" ? text : null;
}

/** Delete the files in one stretch's folder that `record` does not name. */
async function sweep(
  store: DraftFileStore,
  contentKey: string,
  stretchKey: string,
  record: StretchRecord | null,
): Promise<void> {
  const named = ["record", record?.ply, record?.look];
  const prefix = jobPrefix(contentKey);
  for (const key of await store.keys()) {
    const found = key.startsWith(prefix) ? parseStretchFile(key) : null;
    if (found?.stretchKey === stretchKey && !named.includes(found.file)) {
      await store.remove(key);
    }
  }
}

/** Take away what a crash left: files whose stretch has no record, or a
 *  record that can be read and does not name them. */
async function cleanUp(
  store: DraftFileStore,
  contentKey: string,
): Promise<void> {
  const { stretches } = await readJob(store, contentKey);
  for (const [stretchKey, { record }] of stretches) {
    if (record.kind === "none") {
      await sweep(store, contentKey, stretchKey, null);
    } else if (record.kind === "ok") {
      await sweep(store, contentKey, stretchKey, record.record);
    }
  }
}

/** The job's record with `plan` in it: in its old place when it is the
 *  same cut of the walk, else after the others. */
function withPlan(
  old: JobRecord | null,
  plan: PlanToKeep,
  startedAt: number,
): JobRecord {
  const plans = old?.plans ?? [];
  const cut = plan.stretches.join();
  const same = plans.find((p) => p.stretches.join() === cut);
  const line = isWalkedLine(plan.line) ? plan.line : same?.line;
  const next: KeptPlan = {
    id: same?.id ?? crypto.randomUUID(),
    stretches: plan.stretches,
    startedAt,
    line: line ?? null,
  };
  return {
    ...old,
    version: RECORD_VERSION,
    name: plan.name,
    census: plan.census,
    plans:
      same === undefined
        ? [...plans, next]
        : plans.map((p) => (p === same ? next : p)),
  };
}

async function registerPlan(
  store: DraftFileStore,
  contentKey: string,
  plan: PlanToKeep,
  startedAt: number,
): Promise<KeepOutcome | "kept-without-line"> {
  if (plan.stretches.length === 0 || !plan.stretches.every(isStretchKey)) {
    return "not-allowed";
  }
  const before = await readJobRecord(store, contentKey);
  const refusal = refusalOf(before);
  if (refusal !== null) return refusal;
  const old = before.kind === "ok" ? before.record : null;
  const text = textOf(withPlan(old, plan, startedAt), JOB_READERS);
  if (text === null) return "not-allowed";
  const key = jobRecordKey(contentKey);
  if (await store.put(key, text)) {
    return isWalkedLine(plan.line) ? "kept" : "kept-without-line";
  }
  if (before.kind === "none") await store.remove(key);
  return "storage-failed";
}

/** A stretch's record, naming files nobody has used: those of the attempt
 *  kept so far stay as they are until the new record is written. */
function newRecord({ ply, look, facts }: FinishedStretch): StretchRecord {
  const id = crypto.randomUUID();
  return {
    ...storable(facts),
    version: RECORD_VERSION,
    ply: `${id}.ply`,
    plyBytes: ply.size,
    look: look === null ? null : `${id}.jpg`,
    lookBytes: look?.size ?? null,
  };
}

/** Splat, picture, record, in this order: the record makes the stretch
 *  exist. False when one of them did not land. */
async function writeStretch(
  store: DraftFileStore,
  folder: { readonly contentKey: string; readonly stretchKey: string },
  record: StretchRecord,
  text: string,
  { ply, look }: FinishedStretch,
): Promise<boolean> {
  const { contentKey, stretchKey } = folder;
  const put = (file: string, data: Blob | string): Promise<boolean> =>
    store.put(stretchFileKey(contentKey, stretchKey, file), data);
  if (!(await put(record.ply, ply))) return false;
  if (look !== null && record.look !== null) {
    if (!(await put(record.look, look))) return false;
  }
  if (await put("record", text)) return true;
  // A write can land and still report an error. Taking back the files it
  // names would then lose this attempt and the one before it.
  const now = await readStretchRecord(store, contentKey, stretchKey);
  return now.kind === "ok" && now.record.ply === record.ply;
}

/** Whether a later attempt than `attempt` is kept, and whole. */
async function hasNewer(
  store: DraftFileStore,
  contentKey: string,
  stretchKey: string,
  kept: OnDisk<StretchRecord>,
  attempt: number,
): Promise<boolean> {
  return (
    kept.kind === "ok" &&
    kept.record.attempt > attempt &&
    (await filesOf(store, contentKey, stretchKey, kept.record)) !== null
  );
}

async function keepStretch(
  store: DraftFileStore,
  contentKey: string,
  stretchKey: string,
  finished: FinishedStretch,
): Promise<KeepOutcome> {
  if (!isStretchKey(stretchKey)) return "not-allowed";
  const before = await readStretchRecord(store, contentKey, stretchKey);
  const refusal = refusalOf(before);
  if (refusal !== null) return refusal;
  const { attempt } = finished.facts;
  if (await hasNewer(store, contentKey, stretchKey, before, attempt)) {
    return "superseded";
  }
  const record = newRecord(finished);
  const text = textOf(record, STRETCH_READERS);
  if (text === null) return "not-allowed";
  const folder = { contentKey, stretchKey };
  if (await writeStretch(store, folder, record, text, finished)) {
    await sweep(store, contentKey, stretchKey, record);
    return "kept";
  }
  // A refused write leaves its file behind, empty. A record that was not
  // there before goes too: an empty one would read as damaged for ever.
  for (const file of [
    record.ply,
    ...(record.look === null ? [] : [record.look]),
    ...(before.kind === "none" ? ["record"] : []),
  ]) {
    await store.remove(stretchFileKey(contentKey, stretchKey, file));
  }
  return "storage-failed";
}

async function decide(
  store: DraftFileStore,
  contentKey: string,
  stretchKey: string,
  attempt: number,
  decision: StretchFacts["decision"],
): Promise<KeepOutcome> {
  const before = await readStretchRecord(store, contentKey, stretchKey);
  const refusal = refusalOf(before);
  if (refusal !== null) return refusal;
  if (before.kind !== "ok") return "not-allowed";
  const { record } = before;
  if (record.attempt !== attempt) {
    return record.attempt > attempt ? "superseded" : "not-allowed";
  }
  const text = textOf(
    { ...record, version: RECORD_VERSION, decision },
    STRETCH_READERS,
  );
  if (text === null) return "not-allowed";
  return (await store.put(stretchRecordKey(contentKey, stretchKey), text))
    ? "kept"
    : "storage-failed";
}

async function finishedOf(
  store: DraftFileStore,
  contentKey: string,
  stretchKeys: readonly string[],
): Promise<ReadonlyMap<string, StretchFacts>> {
  const out = new Map<string, StretchFacts>();
  for (const key of stretchKeys) {
    const found = await readStretchRecord(store, contentKey, key);
    if (
      found.kind === "ok" &&
      (await filesOf(store, contentKey, key, found.record)) !== null
    ) {
      out.set(key, found.record);
    }
  }
  return out;
}

async function filesOfStretch(
  store: DraftFileStore,
  contentKey: string,
  stretchKey: string,
): Promise<StretchFiles | null> {
  const found = await readStretchRecord(store, contentKey, stretchKey);
  return found.kind === "ok"
    ? filesOf(store, contentKey, stretchKey, found.record)
    : null;
}

/** The job of the recording the page has open. No call of it throws for
 *  trouble with the storage; after `close` none does anything. */
export interface KeptJob {
  /** Add this way of cutting the walk to the job as its training starts;
   *  the same list of stretches again only gets a new start time.
   *  `kept-without-line`: the line holds a number that is not finite. */
  registerPlan(plan: PlanToKeep): Promise<KeepOutcome | "kept-without-line">;
  /** Keep a finished stretch in place of an earlier attempt. */
  keep(stretchKey: string, finished: FinishedStretch): Promise<KeepOutcome>;
  /** Change the decision on the attempt it was made on, if that is kept. */
  decide(
    stretchKey: string,
    attempt: number,
    decision: StretchFacts["decision"],
  ): Promise<KeepOutcome>;
  /** Which of these stretches are finished, with what is known of each. */
  finished(
    stretchKeys: readonly string[],
  ): Promise<ReadonlyMap<string, StretchFacts>>;
  /** A finished stretch's files, else null. */
  files(stretchKey: string): Promise<StretchFiles | null>;
  /** Finish what was asked before, then let the job go. */
  close(): Promise<void>;
}

export type OpenedJob =
  | { readonly kind: "open"; readonly job: KeptJob }
  /** `held`: another tab has it. `newer`: a newer page kept it. */
  | { readonly kind: "held" | "newer" | "unavailable" };

/** Take the job of a recording, new or kept before, until `close`. */
export async function openJob(
  nav: KeptNavigator,
  contentKey: string,
  now: () => number,
): Promise<OpenedJob> {
  const taken = await takeJob(nav, contentKey);
  if (taken.kind !== "taken") return { kind: taken.kind };
  const { store, letGo } = taken;
  if ((await readJob(store, contentKey)).newer) {
    await letGo();
    return { kind: "newer" };
  }
  let last: Promise<unknown> = Promise.resolve();
  let closing: Promise<void> | null = null;
  const queued = <T>(failed: T, step: () => Promise<T>): Promise<T> => {
    const run = last.then(step).catch(() => failed);
    last = run;
    return run;
  };
  const whileOpen = <T>(
    closed: T,
    failed: T,
    step: () => Promise<T>,
  ): Promise<T> =>
    closing === null ? queued(failed, step) : Promise.resolve(closed);
  // First in the queue and never again: a stretch being written looks just
  // like a leftover.
  void queued(undefined, () => cleanUp(store, contentKey));
  const job: KeptJob = {
    registerPlan: (plan) =>
      whileOpen<KeepOutcome | "kept-without-line">(
        "not-allowed",
        "storage-failed",
        () => registerPlan(store, contentKey, plan, now()),
      ),
    keep: (stretchKey, finished) =>
      whileOpen<KeepOutcome>("not-allowed", "storage-failed", () =>
        keepStretch(store, contentKey, stretchKey, finished),
      ),
    decide: (stretchKey, attempt, decision) =>
      whileOpen<KeepOutcome>("not-allowed", "storage-failed", () =>
        decide(store, contentKey, stretchKey, attempt, decision),
      ),
    finished: (stretchKeys) => {
      const none: ReadonlyMap<string, StretchFacts> = new Map();
      return whileOpen(none, none, () =>
        finishedOf(store, contentKey, stretchKeys),
      );
    },
    files: (stretchKey) =>
      whileOpen<StretchFiles | null>(null, null, () =>
        filesOfStretch(store, contentKey, stretchKey),
      ),
    close: () => (closing ??= last.then(letGo)),
  };
  return { kind: "open", job };
}
