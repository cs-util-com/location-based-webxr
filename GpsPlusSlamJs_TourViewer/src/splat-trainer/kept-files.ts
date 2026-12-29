/**
 * What lies on the disk of one recording's job, read through the draft
 * store: a record with its judgement, whether a stretch is whole, and all
 * of a job at once. Reads only; every reader here answers instead of
 * throwing, and none of them says "not there" of what it could not read.
 *
 * @see kept-files.ts.md
 */

import type { CheckedDraftFileStore } from "gps-plus-slam-app-framework/storage";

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
  /** The disk did not answer: it may be there, and of any version. */
  | { readonly kind: "unreadable" };

/** The record under `key`, `own` being the version its page writes. Never
 *  throws. */
export async function readRecord<T>(
  store: CheckedDraftFileStore,
  key: string,
  readers: Readers<T>,
  own?: number,
): Promise<OnDisk<T>> {
  const file = await store.read(key);
  if (file === "absent") return { kind: "none" };
  if (file === "failed") return { kind: "unreadable" };
  try {
    return judgeRecord(await file.text(), readers, own);
  } catch {
    return { kind: "unreadable" };
  }
}

export const readJobRecord = (
  store: CheckedDraftFileStore,
  contentKey: string,
): Promise<OnDisk<JobRecord>> =>
  readRecord(store, jobRecordKey(contentKey), JOB_READERS);

export const readStretchRecord = (
  store: CheckedDraftFileStore,
  contentKey: string,
  stretchKey: string,
): Promise<OnDisk<StretchRecord>> =>
  readRecord(store, stretchRecordKey(contentKey, stretchKey), STRETCH_READERS);

/** A stretch's two files; `look` is null when it has none or a torn one. */
export interface StretchFiles {
  readonly ply: Blob;
  readonly look: Blob | null;
  /** There is a picture, but the disk did not give it: `look` is null. */
  readonly lookUnreadable: boolean;
}

/** A stretch's files when it is finished, null when it is not. */
export type FilesRead = StretchFiles | null | "unreadable";

/** The files `record` names, or null when its splat is missing or not of
 *  the recorded size: then the stretch is not finished. */
export async function filesOf(
  store: CheckedDraftFileStore,
  contentKey: string,
  stretchKey: string,
  record: StretchRecord,
): Promise<FilesRead> {
  const read = (file: string) =>
    store.read(stretchFileKey(contentKey, stretchKey, file));
  const ply = await read(record.ply);
  if (ply === "failed") return "unreadable";
  if (ply === "absent" || ply.size !== record.plyBytes) return null;
  const look = record.look === null ? "absent" : await read(record.look);
  const whole = typeof look === "object" && look.size === record.lookBytes;
  return {
    ply,
    look: whole ? look : null,
    lookUnreadable: look === "failed",
  };
}

/** One stretch as it lies on the disk. */
interface StretchRead {
  readonly record: OnDisk<StretchRecord>;
  /** `unreadable` also beside a record of a version this page cannot read:
   *  a stretch is there, and must not pass for one never kept. */
  readonly files: FilesRead;
}

export async function readStretch(
  store: CheckedDraftFileStore,
  contentKey: string,
  stretchKey: string,
): Promise<StretchRead> {
  const record = await readStretchRecord(store, contentKey, stretchKey);
  if (record.kind === "ok") {
    const files = await filesOf(store, contentKey, stretchKey, record.record);
    return { record, files };
  }
  const nothing = record.kind === "none" || record.kind === "damaged";
  return { record, files: nothing ? null : "unreadable" };
}

/** One stretch's folder. */
export interface StretchFolder extends StretchRead {
  readonly bytes: number;
}

export interface JobOnDisk {
  readonly job: OnDisk<JobRecord>;
  readonly stretches: ReadonlyMap<string, StretchFolder>;
  /** Every key of the job, foreign ones included. */
  readonly keys: readonly string[];
  /** Too low when a file's size could not be read. */
  readonly bytes: number;
  /** `newer`: a newer page wrote one of its records, and the whole job is
   *  left alone. `unknown`: a record could not be read and may be a newer
   *  page's, so nothing of the job may be deleted. */
  readonly writtenBy: "us" | "newer" | "unknown";
}

/** The bytes of all `keys` together, and those in each stretch's folder. */
async function bytesOf(
  store: CheckedDraftFileStore,
  keys: readonly string[],
): Promise<{ readonly all: number; readonly folders: Map<string, number> }> {
  const folders = new Map<string, number>();
  let all = 0;
  for (const key of keys) {
    const file = await store.read(key);
    const size = typeof file === "object" ? file.size : 0;
    all += size;
    const stretchKey = parseStretchFile(key)?.stretchKey;
    if (stretchKey !== undefined) {
      folders.set(stretchKey, (folders.get(stretchKey) ?? 0) + size);
    }
  }
  return { all, folders };
}

function writerOf(records: readonly OnDisk<unknown>[]): JobOnDisk["writtenBy"] {
  const has = (kind: OnDisk<unknown>["kind"]): boolean =>
    records.some((record) => record.kind === kind);
  if (has("newer")) return "newer";
  return has("unreadable") ? "unknown" : "us";
}

/** Everything the store holds of one recording's job, or `unreadable` when
 *  it would not list its files. */
export async function readJob(
  store: CheckedDraftFileStore,
  contentKey: string,
): Promise<JobOnDisk | "unreadable"> {
  const prefix = jobPrefix(contentKey);
  const all = await store.listKeys();
  if (all === undefined) return "unreadable";
  const keys = all.filter((key) => key.startsWith(prefix));
  const bytes = await bytesOf(store, keys);
  const stretches = new Map<string, StretchFolder>();
  for (const [stretchKey, folderBytes] of bytes.folders) {
    const read = await readStretch(store, contentKey, stretchKey);
    stretches.set(stretchKey, { ...read, bytes: folderBytes });
  }
  const job = await readJobRecord(store, contentKey);
  const records = [...stretches.values()].map(({ record }) => record);
  const writtenBy = writerOf([job, ...records]);
  return { job, stretches, keys, bytes: bytes.all, writtenBy };
}
