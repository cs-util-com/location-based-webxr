/**
 * The live page's one kept run on the disk, step by step: a new file first,
 * then the record that names it, then what no record names goes. So a crash
 * after any step leaves the splat before it or the new one, whole. Whoever
 * calls holds the run's lock and lets one call end before the next.
 *
 * @see kept-run.ts.md
 */

import type { CheckedDraftFileStore } from "gps-plus-slam-app-framework/storage";

import { type OnDisk, readRecord } from "../splat-trainer/kept-files.js";
import { judgeRecord } from "../splat-trainer/kept-records.js";
import {
  readStart,
  RUN_READERS,
  RUN_VERSION,
  type RunRecord,
  type RunStart,
  startFile,
} from "./kept-run-format.js";

const RECORD = "record";

/** A splat with what is known of it. */
export interface KeptSplat extends Pick<
  RunRecord,
  "step" | "carry" | "over" | "result"
> {
  readonly ply: Blob;
}

/** A run's start once it is on the disk. */
export type StoredStart = Pick<RunRecord, "start" | "startBytes" | "textBytes">;

export interface FoundRun {
  readonly start: RunStart;
  readonly splat: KeptSplat;
  /** How often it stopped in a row with this as its newest splat. */
  readonly stopped: number;
  readonly log: string;
  readonly stored: StoredStart;
}

/** What lies there. `newer`: of another version of the page, and left alone.
 *  `unreadable`: the disk did not say. `damaged`: it was read, and is no run. */
export type Found =
  | { readonly kind: "found"; readonly run: FoundRun }
  /** `start`: the run its record names, where the record could be read. */
  | { readonly kind: "damaged"; readonly start: string | null }
  | { readonly kind: "none" | "newer" | "unreadable" };

/** `not-allowed`: another version's record lies there. `another-run`: a run
 *  the caller has not said it may replace. */
export type KeepOutcome =
  "kept" | "storage-failed" | "not-allowed" | "another-run";

/** The record. One without a byte in it is none: a crash made its file and
 *  never filled it, so no run was ever named there. */
async function recordOf(
  store: CheckedDraftFileStore,
): Promise<OnDisk<RunRecord>> {
  const found = await readRecord(store, RECORD, RUN_READERS, RUN_VERSION);
  if (found.kind !== "damaged") return found;
  const file = await store.read(RECORD);
  return typeof file === "object" && file.size === 0 ? { kind: "none" } : found;
}

/** The outcome when the disk must not be written over, else null. `known` are
 *  the starts of the runs that may be. */
function refusalOf(
  found: OnDisk<RunRecord>,
  known: readonly (string | null)[],
): KeepOutcome | null {
  if (found.kind === "ok" && !known.includes(found.record.start))
    return "another-run";
  if (found.kind === "unreadable") return "storage-failed";
  return found.kind === "newer" || found.kind === "older"
    ? "not-allowed"
    : null;
}

/** Deletes what the record does not name; nothing where it could not be read
 *  or is of another version. */
export async function sweep(store: CheckedDraftFileStore): Promise<void> {
  const found = await recordOf(store);
  if (found.kind !== "ok" && found.kind !== "none") return;
  const named =
    found.kind === "none"
      ? []
      : [RECORD, found.record.start, found.record.splat];
  for (const key of (await store.listKeys()) ?? []) {
    if (!named.includes(key)) await store.remove(key);
  }
}

/** What lies there, with the splat in memory: its file goes once a newer one
 *  is stored, or the run is saved. */
export async function findRun(store: CheckedDraftFileStore): Promise<Found> {
  const found = await recordOf(store);
  if (found.kind === "older") return { kind: "newer" };
  if (found.kind === "damaged") return { kind: "damaged", start: null };
  if (found.kind !== "ok") return found;
  const { record } = found;
  const damaged = { kind: "damaged", start: record.start } as const;
  const start = await store.read(record.start);
  const splat = await store.read(record.splat);
  if (start === "failed" || splat === "failed") return { kind: "unreadable" };
  const torn =
    start === "absent" ||
    splat === "absent" ||
    start.size !== record.startBytes ||
    splat.size !== record.splatBytes;
  if (torn) return damaged;
  try {
    const begun = await readStart(start, record.textBytes);
    const { step, carry, over, result, tries, log } = record;
    if (begun === null || carry.lastRefine > step) return damaged;
    const ply = new Blob([await splat.arrayBuffer()]);
    const run: FoundRun = {
      ...{ start: begun, splat: { ply, step, carry, over, result } },
      ...{ stopped: over === null ? tries + 1 : 0, log, stored: record },
    };
    return { kind: "found", run };
  } catch {
    return { kind: "unreadable" };
  }
}

/** A run's start as a file no record names yet; null when it could not be
 *  written. */
export async function writeStart(
  store: CheckedDraftFileStore,
  start: RunStart,
): Promise<StoredStart | null> {
  const key = `${crypto.randomUUID()}.start`;
  const { file, textBytes } = startFile(start);
  if (await store.put(key, file))
    return { start: key, startBytes: file.size, textBytes };
  await store.remove(key);
  return null;
}

/** What became of `record` when its write reported an error: it can have
 *  landed all the same, and taking its splat back would then lose both. */
async function afterFailedRecord(
  store: CheckedDraftFileStore,
  record: RunRecord,
): Promise<KeepOutcome> {
  const now = await recordOf(store);
  if (now.kind === "ok" && now.record.splat === record.splat) return "kept";
  if (now.kind !== "unreadable") await store.remove(record.splat);
  return "storage-failed";
}

/** Stores `splat` as the newest one of the run begun with `start`, in place of
 *  that run's older one, a damaged record or the run begun with `replaces`. */
export async function writeSplat(
  store: CheckedDraftFileStore,
  { start, startBytes, textBytes }: StoredStart,
  { ply, step, carry, over, result }: KeptSplat,
  log: string,
  replaces: string | null = null,
): Promise<KeepOutcome> {
  const refusal = refusalOf(await recordOf(store), [start, replaces]);
  if (refusal !== null) return refusal;
  const record: RunRecord = {
    ...{ version: RUN_VERSION, start, startBytes, textBytes },
    ...{ splat: `${crypto.randomUUID()}.ply`, splatBytes: ply.size },
    ...{ step, carry, over, result, tries: 0, log },
  };
  const text = JSON.stringify(record);
  // One that would not read back must not take the place of one that does.
  if (judgeRecord(text, RUN_READERS, RUN_VERSION).kind !== "ok")
    return "not-allowed";
  if (!(await store.put(record.splat, ply))) {
    await store.remove(record.splat);
    return "storage-failed";
  }
  const outcome = (await store.put(RECORD, text))
    ? "kept"
    : await afterFailedRecord(store, record);
  if (outcome === "kept") await sweep(store);
  return outcome;
}

/** The record when it is that of the run begun with `start`. */
async function ownRecord(
  store: CheckedDraftFileStore,
  { start }: StoredStart,
): Promise<RunRecord | null> {
  const found = await recordOf(store);
  return found.kind === "ok" && found.record.start === start
    ? found.record
    : null;
}

/** Changes what is noted of the run; its splat stays. */
export async function noteRun(
  store: CheckedDraftFileStore,
  start: StoredStart,
  change: (
    was: RunRecord,
  ) => Partial<Pick<RunRecord, "tries" | "over" | "log">>,
): Promise<KeepOutcome> {
  const was = await ownRecord(store, start);
  if (was === null) return "storage-failed";
  const text = JSON.stringify({ ...was, ...change(was) });
  return (await store.put(RECORD, text)) ? "kept" : "storage-failed";
}

/** Deletes the run begun with `start`, its record first; another run stays.
 *  False when it may still be there. */
export async function removeRun(
  store: CheckedDraftFileStore,
  start: StoredStart,
): Promise<boolean> {
  if ((await ownRecord(store, start)) !== null) {
    await store.remove(RECORD);
    if ((await recordOf(store)).kind !== "none") return false;
    await sweep(store);
    return true;
  }
  await store.remove(start.start);
  const left = await recordOf(store);
  return left.kind !== "unreadable";
}
