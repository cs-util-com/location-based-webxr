/**
 * The kept jobs without their recording: what is there, one plan's
 * stretches handed out to be saved, and a job deleted. Handing out and
 * deleting take the job's lock for that action alone. The list only asks who
 * holds which: taking a lock to look would turn away a tab that opens the
 * recording at that moment, and it would then keep nothing.
 *
 * @see kept-list.ts.md
 */

import type { DraftFileStore } from "gps-plus-slam-app-framework/storage";

import {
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
import type {
  JobRecord,
  KeptPlan,
  StretchFacts,
  WalkedLine,
} from "./kept-records.js";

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

const finishedIn = (folders: Folders): number =>
  folders.filter(([, folder]) => folder.files !== null).length;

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
  if (found.newer) {
    return [{ ...other, state: "newer", finished: 0, bytes: found.bytes }];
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
    };
  });
  const others = othersOf(found);
  const finished = finishedIn(others);
  // Without a plan the entry stands even with nothing finished: it is the
  // only way to see and free what lies there.
  if (finished > 0 || entries.length === 0) {
    entries.push({ ...other, finished, bytes: bytesOf(others) });
  }
  return entries;
}

/** Every kept job, one entry per plan. What it says of a job in use may be
 *  out of date a moment later; the actions ask again. */
export async function listJobs(nav: KeptNavigator): Promise<KeptList> {
  const store = await openKeptStore(nav);
  if (store === undefined) return { kind: "unavailable" };
  const held = await heldJobs(nav);
  const recordings = new Set(
    (await store.keys()).flatMap((key) => contentKeyOf(key) ?? []),
  );
  const entries: KeptEntry[] = [];
  for (const contentKey of recordings) {
    const found = await readJob(store, contentKey);
    entries.push(...entriesOf(contentKey, found, held.has(contentKey)));
  }
  return { kind: "listed", entries };
}

/** The finished ones among `folders`, with their facts and files. */
const handedFrom = (folders: Folders): HandedPlan["stretches"] =>
  folders.flatMap(([stretchKey, { record, files }]) =>
    record.kind === "ok" && files !== null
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
    const stretches = [...handedFrom(othersOf(found))].sort(
      (a, b) => a.facts.index - b.facts.index,
    );
    return { ...recording, line: null, planned: null, stretches };
  }
  const plan = record?.plans.find((p) => p.id === planId);
  if (plan === undefined) return null;
  return {
    ...recording,
    line: plan.line,
    planned: plan.stretches.length,
    stretches: handedFrom(foldersOf(found, plan)),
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
    if (found.newer) return { kind: "newer" };
    const plan = found.keys.length === 0 ? null : planOf(found, planId);
    return plan === null
      ? { kind: "missing" }
      : { kind: "done", result: await use(plan) };
  });
  return typeof out === "string" ? { kind: out } : out;
}

async function deleteAll(
  store: DraftFileStore,
  contentKey: string,
): Promise<DeleteOutcome> {
  const { keys, newer } = await readJob(store, contentKey);
  if (newer) return "newer";
  // Records first, so that a deletion cut short lists no stretch whose
  // splat is gone; the job's own last and only when all else is gone, so
  // that what is left keeps its name in the list.
  const isRecord = (key: string): boolean =>
    parseStretchFile(key)?.file === "record";
  const jobKey = jobRecordKey(contentKey);
  const files = keys.filter((key) => key !== jobKey);
  for (const key of files.filter(isRecord)) await store.remove(key);
  for (const key of files.filter((k) => !isRecord(k))) await store.remove(key);
  // The store does not say whether a removal worked.
  const left = async (): Promise<string[]> =>
    (await store.keys()).filter((key) => keys.includes(key));
  if ((await left()).every((key) => key === jobKey)) await store.remove(jobKey);
  return (await left()).length === 0 ? "deleted" : "storage-failed";
}

/** Delete everything kept of one recording, all its plans together. */
export const deleteJob = (
  nav: KeptNavigator,
  contentKey: string,
): Promise<DeleteOutcome> =>
  withJob(nav, contentKey, (store) => deleteAll(store, contentKey));
