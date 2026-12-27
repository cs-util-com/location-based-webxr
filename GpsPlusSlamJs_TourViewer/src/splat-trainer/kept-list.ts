/**
 * The kept jobs without their recording: what is there, one plan's
 * stretches handed out to be saved, and a job deleted. Handing out and
 * deleting take the job's lock for that action alone. The list only asks who
 * holds which: taking a lock to look would turn away a tab that opens the
 * recording at that moment, and it would then keep nothing.
 *
 * @see kept-list.ts.md
 */

import type { CheckedDraftFileStore } from "gps-plus-slam-app-framework/storage";

import type { WalkedLine } from "../splat-view/splat-package-format.js";
import {
  type FilesRead,
  type JobOnDisk,
  readJob,
  type StretchFiles,
  type StretchFolder,
} from "./kept-files.js";
import { contentKeyOf, jobRecordKey, parseStretchFile } from "./kept-keys.js";
import {
  heldJobs,
  type KeptNavigator,
  openKeptStore,
  withJob,
} from "./kept-lock.js";
import type { JobRecord, KeptPlan, StretchFacts } from "./kept-records.js";

/** One line of the list: a plan, or what no readable plan names. */
export interface KeptEntry {
  readonly contentKey: string;
  /** Null for the job's other finished stretches. */
  readonly planId: string | null;
  /** Only a `free` job can be saved or deleted: `held` is open in some tab,
   *  `newer` was kept by a newer version of the page. */
  readonly state: "free" | "held" | "newer";
  /** The recording's file name, when the job's record can be read. */
  readonly name: string | null;
  /** When the plan's training last started (epoch ms). */
  readonly startedAt: number | null;
  readonly finished: number;
  readonly planned: number | null;
  /** What this entry's stretches take. */
  readonly bytes: number;
  /** What deleting the job frees, all its entries together. */
  readonly jobBytes: number;
  /** Something of it could not be read just now: more may be there than is
   *  said here. */
  readonly unreadable: boolean;
}

export type KeptList =
  | { readonly kind: "listed"; readonly entries: readonly KeptEntry[] }
  | { readonly kind: "unavailable" };

/** One plan's finished stretches, along the walk. */
export interface HandedPlan {
  readonly name: string | null;
  readonly census: JobRecord["census"] | null;
  readonly line: WalkedLine | null;
  readonly planned: number | null;
  /** Something could not be read just now and may be missing here. */
  readonly unreadable: boolean;
  readonly stretches: readonly (StretchFiles & {
    readonly stretchKey: string;
    readonly facts: StretchFacts;
  })[];
}

export type HandedOut<T> =
  | { readonly kind: "done"; readonly result: T }
  | { readonly kind: "held" | "newer" | "missing" | "unavailable" };

export type DeleteOutcome =
  "deleted" | "storage-failed" | "held" | "newer" | "unavailable";

const recordOf = (found: JobOnDisk): JobRecord | null =>
  found.job.kind === "ok" ? found.job.record : null;

type Folders = readonly (readonly [string, StretchFolder])[];

const foldersOf = (found: JobOnDisk, plan: KeptPlan): Folders =>
  [...new Set(plan.stretches)].flatMap((key) => {
    const folder = found.stretches.get(key);
    return folder === undefined ? [] : [[key, folder] as const];
  });

/** The stretches no readable plan names. */
function othersOf(found: JobOnDisk): Folders {
  const planned = new Set(recordOf(found)?.plans.flatMap((p) => p.stretches));
  return [...found.stretches].filter(([key]) => !planned.has(key));
}

const isWhole = (files: FilesRead): files is StretchFiles =>
  files !== null && files !== "unreadable";

const finishedIn = (folders: Folders): number =>
  folders.filter(([, folder]) => isWhole(folder.files)).length;

/** Whether more may be there than `folders` show. */
const unreadIn = (found: JobOnDisk, folders: Folders): boolean =>
  found.job.kind === "unreadable" ||
  folders.some(
    ([, { files }]) =>
      files === "unreadable" || (isWhole(files) && files.lookUnreadable),
  );

const bytesOf = (folders: Folders): number =>
  folders.reduce((sum, [, folder]) => sum + folder.bytes, 0);

function entriesOf(
  contentKey: string,
  found: JobOnDisk,
  held: boolean,
): KeptEntry[] {
  const record = recordOf(found);
  const common = {
    contentKey,
    state: held ? ("held" as const) : ("free" as const),
    name: record?.name ?? null,
    jobBytes: found.bytes,
  };
  const other = {
    ...common,
    planId: null,
    startedAt: null,
    planned: null,
  };
  if (found.writtenBy === "newer") {
    const none = { finished: 0, bytes: found.bytes, unreadable: false };
    return [{ ...other, ...none, state: "newer" }];
  }
  const entries: KeptEntry[] = (record?.plans ?? []).map((plan) => {
    const folders = foldersOf(found, plan);
    return {
      ...common,
      planId: plan.id,
      startedAt: plan.startedAt,
      finished: finishedIn(folders),
      planned: plan.stretches.length,
      bytes: bytesOf(folders),
      unreadable: unreadIn(found, folders),
    };
  });
  const others = othersOf(found);
  const finished = finishedIn(others);
  const unreadable = unreadIn(found, others);
  // Without a plan the entry stands even with nothing finished: it is the
  // only way to see and free what lies there.
  if (finished > 0 || unreadable || entries.length === 0) {
    entries.push({ ...other, finished, bytes: bytesOf(others), unreadable });
  }
  return entries;
}

/** Every kept job, one entry per plan; `unavailable` also when the storage
 *  would not list its files, which is not the same as none. What it says of
 *  a job in use may be out of date a moment later; the actions ask again. */
export async function listJobs(nav: KeptNavigator): Promise<KeptList> {
  const store = await openKeptStore(nav);
  if (store === undefined) return { kind: "unavailable" };
  const held = await heldJobs(nav);
  const keys = await store.listKeys();
  if (keys === undefined) return { kind: "unavailable" };
  const recordings = new Set(keys.flatMap((key) => contentKeyOf(key) ?? []));
  const entries: KeptEntry[] = [];
  for (const contentKey of recordings) {
    const found = await readJob(store, contentKey);
    if (found === "unreadable") return { kind: "unavailable" };
    entries.push(...entriesOf(contentKey, found, held.has(contentKey)));
  }
  return { kind: "listed", entries };
}

/** The finished ones among `folders`, with their facts and files. */
const handedFrom = (folders: Folders): HandedPlan["stretches"] =>
  folders.flatMap(([stretchKey, { record, files }]) =>
    record.kind === "ok" && isWhole(files)
      ? [{ stretchKey, facts: record.record, ...files }]
      : [],
  );

function planOf(found: JobOnDisk, planId: string | null): HandedPlan | null {
  const record = recordOf(found);
  const recording = {
    name: record?.name ?? null,
    census: record?.census ?? null,
  };
  if (planId === null) {
    // No plan gives these an order; their place along the walk does.
    const others = othersOf(found);
    const stretches = [...handedFrom(others)].sort(
      (a, b) => a.facts.index - b.facts.index,
    );
    const unreadable = unreadIn(found, others);
    return { ...recording, line: null, planned: null, unreadable, stretches };
  }
  const plan = record?.plans.find((p) => p.id === planId);
  if (plan === undefined) return null;
  const folders = foldersOf(found, plan);
  return {
    ...recording,
    line: plan.line,
    planned: plan.stretches.length,
    unreadable: unreadIn(found, folders),
    stretches: handedFrom(folders),
  };
}

/**
 * Give one plan's finished stretches (`planId` null: those no plan names)
 * to `use`, and hold the job until `use` settles: the files are read from
 * the disk as they are used, so nobody may delete them meanwhile. Rejects
 * only with what `use` rejects with.
 */
export async function handOut<T>(
  nav: KeptNavigator,
  contentKey: string,
  planId: string | null,
  use: (plan: HandedPlan) => Promise<T>,
): Promise<HandedOut<T>> {
  const out = await withJob<HandedOut<T>>(nav, contentKey, async (store) => {
    const found = await readJob(store, contentKey);
    if (found === "unreadable") return { kind: "unavailable" };
    if (found.writtenBy === "newer") return { kind: "newer" };
    const plan = found.keys.length === 0 ? null : planOf(found, planId);
    if (plan !== null) return { kind: "done", result: await use(plan) };
    const unread = found.job.kind === "unreadable";
    return { kind: unread ? "unavailable" : "missing" };
  });
  return typeof out === "string" ? { kind: out } : out;
}

async function deleteAll(
  store: CheckedDraftFileStore,
  contentKey: string,
): Promise<DeleteOutcome> {
  const found = await readJob(store, contentKey);
  if (found === "unreadable") return "storage-failed";
  if (found.writtenBy === "newer") return "newer";
  // A record that could not be read may be a newer page's.
  if (found.writtenBy === "unknown") return "storage-failed";
  const { keys } = found;
  // Records first, so that a deletion cut short lists no stretch whose
  // splat is gone; the job's own last and only when all else is gone, so
  // that what is left keeps its name in the list.
  const isRecord = (key: string): boolean =>
    parseStretchFile(key)?.file === "record";
  const jobKey = jobRecordKey(contentKey);
  const files = keys.filter((key) => key !== jobKey);
  for (const key of files.filter(isRecord)) await store.remove(key);
  for (const key of files.filter((k) => !isRecord(k))) await store.remove(key);
  // The store does not say whether a removal worked, and a listing that
  // failed (undefined) does not either.
  const left = async (): Promise<readonly string[] | undefined> =>
    (await store.listKeys())?.filter((key) => keys.includes(key));
  if ((await left())?.every((key) => key === jobKey) === true) {
    await store.remove(jobKey);
  }
  return (await left())?.length === 0 ? "deleted" : "storage-failed";
}

/** Delete everything kept of one recording, all its plans together. */
export const deleteJob = (
  nav: KeptNavigator,
  contentKey: string,
): Promise<DeleteOutcome> =>
  withJob(nav, contentKey, (store) => deleteAll(store, contentKey));
