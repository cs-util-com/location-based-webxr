/**
 * A record as it lies on the disk, read through the draft store with its
 * judgement. It answers instead of throwing, and never says "not there" of
 * what it could not read.
 *
 * @see kept-files.ts.md
 */

import type { CheckedDraftFileStore } from "gps-plus-slam-app-framework/storage";

import { type Judged, judgeRecord, type Readers } from "./kept-records.js";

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
  own: number,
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
