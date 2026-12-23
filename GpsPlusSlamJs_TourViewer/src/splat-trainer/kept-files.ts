/**
 * What lies on the disk of one recording's job, read through the draft
 * store: a record with its judgement, whether a stretch is whole, and all
 * of a job at once. Reads only; every reader here answers instead of
 * throwing.
 *
 * @see kept-files.ts.md
 */

import type { DraftFileStore } from "gps-plus-slam-app-framework/storage";

import {
  jobPrefix,
  jobRecordKey,
  parseStretchFile,
  stretchFileKey,
  stretchRecordKey,
} from "./kept-keys.js";
import {
  JOB_READERS,
  type JobRecord,
  type Judged,
  judgeRecord,
  type Readers,
  STRETCH_READERS,
  type StretchRecord,
} from "./kept-records.js";

/** A record as it lies on the disk. */
export type OnDisk<T> =
  | Judged<T>
  | { readonly kind: "none" }
  /** There, but the disk would not give it: it may be of any version. */
  | { readonly kind: "unreadable" };

async function readRecord<T>(
  store: DraftFileStore,
  key: string,
  readers: Readers<T>,
): Promise<OnDisk<T>> {
  try {
    const text = await store.getText(key);
    if (text !== undefined) return judgeRecord(text, readers);
    // The store gives nothing both for a file that is not there and for one
    // it could not open; only the listing tells them apart.
    return { kind: (await store.keys()).includes(key) ? "unreadable" : "none" };
  } catch {
    return { kind: "unreadable" };
  }
}

export const readJobRecord = (
  store: DraftFileStore,
  contentKey: string,
): Promise<OnDisk<JobRecord>> =>
  readRecord(store, jobRecordKey(contentKey), JOB_READERS);

export const readStretchRecord = (
  store: DraftFileStore,
  contentKey: string,
  stretchKey: string,
): Promise<OnDisk<StretchRecord>> =>
  readRecord(store, stretchRecordKey(contentKey, stretchKey), STRETCH_READERS);

/** A stretch's two files; `look` is null when it has none or a torn one. */
export interface StretchFiles {
  readonly ply: Blob;
  readonly look: Blob | null;
}

/** The files `record` names, or null when its splat is missing or not of
 *  the recorded size: then the stretch is not finished. */
export async function filesOf(
  store: DraftFileStore,
  contentKey: string,
  stretchKey: string,
  record: StretchRecord,
): Promise<StretchFiles | null> {
  const get = (file: string) =>
    store.getBlob(stretchFileKey(contentKey, stretchKey, file));
  const ply = await get(record.ply);
  if (ply?.size !== record.plyBytes) return null;
  const look = record.look === null ? undefined : await get(record.look);
  return {
    ply,
    look: look !== undefined && look.size === record.lookBytes ? look : null,
  };
}

/** One stretch's folder. */
export interface StretchFolder {
  readonly record: OnDisk<StretchRecord>;
  /** Its files when it is finished, else null. */
  readonly files: StretchFiles | null;
  readonly bytes: number;
}

export interface JobOnDisk {
  readonly job: OnDisk<JobRecord>;
  readonly stretches: ReadonlyMap<string, StretchFolder>;
  /** Every key of the job, foreign ones included. */
  readonly keys: readonly string[];
  readonly bytes: number;
  /** A newer page wrote one of its records: the whole job is left alone. */
  readonly newer: boolean;
}

/** Everything the store holds of one recording's job. */
export async function readJob(
  store: DraftFileStore,
  contentKey: string,
): Promise<JobOnDisk> {
  const prefix = jobPrefix(contentKey);
  const keys = (await store.keys()).filter((key) => key.startsWith(prefix));
  const sizes = new Map<string, number>();
  let bytes = 0;
  for (const key of keys) {
    const size = (await store.getBlob(key))?.size ?? 0;
    bytes += size;
    const stretchKey = parseStretchFile(key)?.stretchKey;
    if (stretchKey !== undefined) {
      sizes.set(stretchKey, (sizes.get(stretchKey) ?? 0) + size);
    }
  }
  const stretches = new Map<string, StretchFolder>();
  for (const [stretchKey, folderBytes] of sizes) {
    const record = await readStretchRecord(store, contentKey, stretchKey);
    const files =
      record.kind === "ok"
        ? await filesOf(store, contentKey, stretchKey, record.record)
        : null;
    stretches.set(stretchKey, { record, files, bytes: folderBytes });
  }
  const job = await readJobRecord(store, contentKey);
  const newer =
    job.kind === "newer" ||
    [...stretches.values()].some((s) => s.record.kind === "newer");
  return { job, stretches, keys, bytes, newer };
}
