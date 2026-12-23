/**
 * One recording's job while the page works on it: registers plans, keeps
 * finished stretches and the person's decisions, and gives them back. All
 * of it runs in one queue, one step at a time, so no two writes overlap and
 * nothing is read half-way through one. The disk is the only truth: each
 * step reads the record it is about to change.
 *
 * @see kept-job.ts.md
 */

import type { CheckedDraftFileStore } from "gps-plus-slam-app-framework/storage";
import { createKeyedChain } from "gps-plus-slam-app-framework/utils/keyed-chain";

import {
  isWalkedLine,
  type WalkedLine,
} from "../splat-view/splat-package-format.js";
import {
  filesOf,
  type FilesRead,
  type JobOnDisk,
  type OnDisk,
  readJob,
  readJobRecord,
  readStretch,
  readStretchRecord,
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
  JOB_READERS,
  type JobRecord,
  judgeRecord,
  type KeptPlan,
  RECORD_VERSION,
  STRETCH_READERS,
  type StretchFacts,
  type StretchRecord,
} from "./kept-records.js";

/** What became of a write. `storage-failed`: the disk refused it, or did
 *  not say what the write would replace; it can be asked again.
 *  `superseded`: a newer attempt is kept already.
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

/** The same, asked of the job in which a stretch is to be written. A job's
 *  record of an old version nobody reads bars only its own replacement. */
async function jobRefusal(
  store: CheckedDraftFileStore,
  contentKey: string,
): Promise<KeepOutcome | null> {
  const job = await readJobRecord(store, contentKey);
  return job.kind === "older" ? null : refusalOf(job);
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

/** Delete the files in one stretch's folder that `record` does not name.
 *  The caller has read that record, or knows that there is none (null). */
async function sweep(
  store: CheckedDraftFileStore,
  contentKey: string,
  stretchKey: string,
  record: StretchRecord | null,
): Promise<void> {
  const named = ["record", record?.ply, record?.look];
  const prefix = jobPrefix(contentKey);
  for (const key of (await store.listKeys()) ?? []) {
    const found = key.startsWith(prefix) ? parseStretchFile(key) : null;
    if (found?.stretchKey === stretchKey && !named.includes(found.file)) {
      await store.remove(key);
    }
  }
}

/** Take away what a crash left: files whose stretch has no record, or a
 *  record that can be read and does not name them. Only in a job whose
 *  records could all be read, none of them a newer page's. */
async function cleanUp(
  store: CheckedDraftFileStore,
  contentKey: string,
): Promise<void> {
  const found = await readJob(store, contentKey);
  if (found === "unreadable" || found.writtenBy !== "us") return;
  for (const [stretchKey, { record }] of found.stretches) {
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
    ...same,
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
  store: CheckedDraftFileStore,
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

interface Folder {
  readonly contentKey: string;
  readonly stretchKey: string;
}

/** Delete what a write that failed has left. */
async function takeBack(
  store: CheckedDraftFileStore,
  keys: readonly string[],
): Promise<"storage-failed"> {
  for (const key of keys) await store.remove(key);
  return "storage-failed";
}

/** What became of `record` when its write reported an error. A write can
 *  land all the same. Taking back the `files` it names would then lose this
 *  attempt and the one before it, so they go only once the disk has shown a
 *  record that does not name them, or none. */
async function afterFailedRecord(
  store: CheckedDraftFileStore,
  { contentKey, stretchKey }: Folder,
  record: StretchRecord,
  files: readonly string[],
  hadRecord: boolean,
): Promise<"kept" | "storage-failed"> {
  const now = await readStretchRecord(store, contentKey, stretchKey);
  if (now.kind === "unreadable") return "storage-failed";
  if (now.kind === "ok" && now.record.ply === record.ply) return "kept";
  // A torn record where there was none would read as damaged for ever.
  const torn = now.kind === "damaged" && !hadRecord;
  const recordKey = stretchRecordKey(contentKey, stretchKey);
  return takeBack(store, torn ? [...files, recordKey] : files);
}

/** Splat, picture, record, in this order: the record makes the stretch
 *  exist. A refused write leaves its file behind, empty, so what did not
 *  become a stretch is taken back. `hadRecord`: one was there before. */
async function writeStretch(
  store: CheckedDraftFileStore,
  folder: Folder,
  record: StretchRecord,
  text: string,
  { ply, look }: FinishedStretch,
  hadRecord: boolean,
): Promise<"kept" | "storage-failed"> {
  const { contentKey, stretchKey } = folder;
  const files: string[] = [];
  const put = (file: string, data: Blob): Promise<boolean> => {
    const key = stretchFileKey(contentKey, stretchKey, file);
    files.push(key);
    return store.put(key, data);
  };
  if (!(await put(record.ply, ply))) return takeBack(store, files);
  if (look !== null && record.look !== null) {
    if (!(await put(record.look, look))) return takeBack(store, files);
  }
  return (await store.put(stretchRecordKey(contentKey, stretchKey), text))
    ? "kept"
    : afterFailedRecord(store, folder, record, files, hadRecord);
}

/** The answer when a later attempt than `attempt` is kept and whole, or may
 *  be; null when `attempt` may take its place. */
async function newerAttempt(
  store: CheckedDraftFileStore,
  contentKey: string,
  stretchKey: string,
  kept: OnDisk<StretchRecord>,
  attempt: number,
): Promise<KeepOutcome | null> {
  if (kept.kind !== "ok" || kept.record.attempt <= attempt) return null;
  const files = await filesOf(store, contentKey, stretchKey, kept.record);
  if (files === null) return null;
  return files === "unreadable" ? "storage-failed" : "superseded";
}

async function keepStretch(
  store: CheckedDraftFileStore,
  contentKey: string,
  stretchKey: string,
  finished: FinishedStretch,
): Promise<KeepOutcome> {
  if (!isStretchKey(stretchKey)) return "not-allowed";
  const before = await readStretchRecord(store, contentKey, stretchKey);
  const { attempt } = finished.facts;
  const refusal =
    refusalOf(before) ??
    (await jobRefusal(store, contentKey)) ??
    (await newerAttempt(store, contentKey, stretchKey, before, attempt));
  if (refusal !== null) return refusal;
  const record = newRecord(finished);
  const text = textOf(record, STRETCH_READERS);
  if (text === null) return "not-allowed";
  const folder = { contentKey, stretchKey };
  const hadRecord = before.kind !== "none";
  const outcome = await writeStretch(
    store,
    folder,
    record,
    text,
    finished,
    hadRecord,
  );
  if (outcome === "kept") await sweep(store, contentKey, stretchKey, record);
  return outcome;
}

async function decide(
  store: CheckedDraftFileStore,
  contentKey: string,
  stretchKey: string,
  attempt: number,
  decision: StretchFacts["decision"],
): Promise<KeepOutcome> {
  const before = await readStretchRecord(store, contentKey, stretchKey);
  const refusal = refusalOf(before) ?? (await jobRefusal(store, contentKey));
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

/** The finished ones among some stretches. One that is missing was never
 *  kept, or is not whole. `unreadable`: the disk did not say, or a record
 *  lies there that this page cannot read, so training it again may be for
 *  nothing. */
type FinishedOnes = ReadonlyMap<string, StretchFacts | "unreadable">;

async function finishedOf(
  store: CheckedDraftFileStore,
  contentKey: string,
  stretchKeys: readonly string[],
): Promise<FinishedOnes> {
  const out = new Map<string, StretchFacts | "unreadable">();
  for (const key of stretchKeys) {
    const { record, files } = await readStretch(store, contentKey, key);
    if (files === "unreadable") out.set(key, "unreadable");
    else if (files !== null && record.kind === "ok") {
      out.set(key, record.record);
    }
  }
  return out;
}

/** The job of the recording the page has open. No call of it throws for
 *  trouble with the storage; after `close` none does anything. */
export interface KeptJob {
  /** Add this way of cutting the walk to the job as its training starts;
   *  the same list of stretches again only gets a new start time.
   *  `kept-without-line`: the line has an empty piece or a number that is not
   *  finite. */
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
  finished(stretchKeys: readonly string[]): Promise<FinishedOnes>;
  /** A finished stretch's files, else null; `unreadable` as in `finished`. */
  files(stretchKey: string): Promise<FilesRead>;
  /** Finish what was asked before, then let the job go. */
  close(): Promise<void>;
}

export type OpenedJob =
  | { readonly kind: "open"; readonly job: KeptJob }
  /** `held`: another tab has it. `newer`: a newer page kept it.
   *  `unreadable`: the disk did not say what is kept, so nothing is written
   *  or deleted; opening it again asks again. */
  | { readonly kind: "held" | "newer" | "unreadable" | "unavailable" };

/** Why a job is not opened, else null. One stretch that could not be read
 *  does not close the job: the others can still be kept. */
function openRefusal(
  found: JobOnDisk | "unreadable",
): "newer" | "unreadable" | null {
  if (found === "unreadable") return found;
  if (found.writtenBy === "newer") return "newer";
  return found.job.kind === "unreadable" ? "unreadable" : null;
}

/** Take the job of a recording, new or kept before, until `close`. */
export async function openJob(
  nav: KeptNavigator,
  contentKey: string,
  now: () => number,
): Promise<OpenedJob> {
  const taken = await takeJob(nav, contentKey);
  if (taken.kind !== "taken") return { kind: taken.kind };
  const { store, letGo } = taken;
  const refusal = openRefusal(await readJob(store, contentKey));
  if (refusal !== null) {
    await letGo();
    return { kind: refusal };
  }
  const chain = createKeyedChain();
  let closing: Promise<void> | null = null;
  const queued = <T>(failed: T, step: () => Promise<T>): Promise<T> =>
    chain.run(contentKey, step).catch(() => failed);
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
      const unread: FinishedOnes = new Map(
        stretchKeys.map((key) => [key, "unreadable"] as const),
      );
      return whileOpen(unread, unread, () =>
        finishedOf(store, contentKey, stretchKeys),
      );
    },
    files: (stretchKey) =>
      whileOpen<FilesRead>(
        "unreadable",
        "unreadable",
        async () => (await readStretch(store, contentKey, stretchKey)).files,
      ),
    close: () => (closing ??= chain.run(contentKey, letGo)),
  };
  return { kind: "open", job };
}
