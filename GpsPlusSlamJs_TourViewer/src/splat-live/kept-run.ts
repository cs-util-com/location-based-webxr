/**
 * The live page's one kept run on the disk, step by step: a new file first,
 * then the record that names it, then what no record names goes. So a crash
 * after any step leaves the splat before it or the new one, whole, and every
 * other piece as it was. Whoever calls holds the run's lock and lets one call
 * end before the next.
 *
 * @see kept-run.ts.md
 */

import type { CheckedDraftFileStore } from "gps-plus-slam-app-framework/storage";

import { type OnDisk, readRecord } from "../splat-trainer/kept-files.js";
import { judgeRecord } from "../splat-trainer/kept-records.js";
import {
  type LeftOut,
  numberOf,
  type PartRecord,
  plannedNumbers,
  readStart,
  RUN_READERS,
  RUN_VERSION,
  type RunRecord,
  type RunStart,
  type SplatRecord,
  startFile,
} from "./kept-run-format.js";

const RECORD = "record";

/** A splat with what is known of it. */
export interface KeptSplat extends Pick<
  SplatRecord,
  "step" | "carry" | "over" | "result" | "saved"
> {
  readonly ply: Blob;
}

/** What is known of a splat, without its file. */
const knownOf = (its: Omit<KeptSplat, "ply">): Omit<KeptSplat, "ply"> => ({
  ...{ step: its.step, carry: its.carry, over: its.over, result: its.result },
  ...(its.saved === true ? { saved: true } : {}),
});

/** A piece's start once it is on the disk. */
export type StoredStart = Pick<
  PartRecord,
  "start" | "startBytes" | "textBytes"
>;

/** A piece that has a splat. */
export interface FoundPart {
  readonly number: number;
  readonly start: RunStart;
  readonly splat: KeptSplat;
  /** Of the longer run that makes it sharper; null without a whole one. */
  readonly sharper: KeptSplat | null;
  /** The record names one that is not whole or could not be read. It stays. */
  readonly unread: boolean;
  readonly stored: StoredStart;
}

export interface FoundRun {
  readonly id: string;
  /** Along the walk, at least one. */
  readonly parts: readonly FoundPart[];
  readonly leftOut: readonly LeftOut[];
  /** For the pieces that were not begun; null without any, or where it could
   *  not be stored. Still on the disk. */
  readonly recording: Blob | null;
  /** How often it stopped in a row without a newer splat; 0 for one with
   *  nothing left to do. */
  readonly stopped: number;
  readonly log: string;
}

/** What lies there. `newer`: of another version of the page, and left alone.
 *  `unreadable`: the disk did not say. `damaged`: it was read, and is no run. */
export type Found =
  | { readonly kind: "found"; readonly run: FoundRun }
  /** `id`: of the run its record names, where the record could be read. */
  | { readonly kind: "damaged"; readonly id: string | null }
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
 *  the runs that may be. */
function refusalOf(
  found: OnDisk<RunRecord>,
  known: readonly (string | null)[],
): KeepOutcome | null {
  if (found.kind === "ok" && !known.includes(found.record.run))
    return "another-run";
  if (found.kind === "unreadable") return "storage-failed";
  return found.kind === "newer" || found.kind === "older"
    ? "not-allowed"
    : null;
}

const filesOf = ({ parts, recording }: RunRecord): readonly string[] => [
  ...[RECORD, ...parts.flatMap(({ start, splat }) => [start, splat])],
  ...parts.flatMap(({ sharper }) => (sharper === null ? [] : [sharper.splat])),
  ...(recording === null ? [] : [recording.file]),
];

/** Deletes what neither the record nor `spared` names; nothing where the
 *  record could not be read or is of another version. */
export async function sweep(
  store: CheckedDraftFileStore,
  spared: readonly string[] = [],
): Promise<void> {
  const found = await recordOf(store);
  if (found.kind !== "ok" && found.kind !== "none") return;
  const named = found.kind === "none" ? [] : filesOf(found.record);
  for (const key of (await store.listKeys()) ?? []) {
    if (!named.includes(key) && !spared.includes(key)) await store.remove(key);
  }
}

/** The splat of a longer run, in memory. Null for one that is not whole or
 *  cannot be read: the first one is there all the same. */
async function readSharper(
  store: CheckedDraftFileStore,
  { step: first, sharper }: PartRecord,
): Promise<KeptSplat | null> {
  if (sharper === null) return null;
  const { splat, splatBytes, step, carry } = sharper;
  const file = await store.read(splat);
  if (typeof file !== "object" || file.size !== splatBytes) return null;
  if (step < first || carry.lastRefine > step) return null;
  try {
    const ply = new Blob([await file.arrayBuffer()]);
    return { ply, ...knownOf(sharper) };
  } catch {
    return null;
  }
}

/** One piece's files, the splat in memory: its file goes once a newer one is
 *  stored, or the run is saved. Null for one that is not whole. */
async function readPart(
  store: CheckedDraftFileStore,
  part: PartRecord,
): Promise<FoundPart | null | "unreadable"> {
  const start = await store.read(part.start);
  const splat = await store.read(part.splat);
  if (start === "failed" || splat === "failed") return "unreadable";
  if (
    start === "absent" ||
    splat === "absent" ||
    start.size !== part.startBytes ||
    splat.size !== part.splatBytes
  )
    return null;
  try {
    const begun = await readStart(start, part.textBytes);
    const { number, step, carry } = part;
    if (begun === null || numberOf(begun) !== number || carry.lastRefine > step)
      return null;
    const ply = new Blob([await splat.arrayBuffer()]);
    const sharper = await readSharper(store, part);
    return {
      ...{ number, start: begun, splat: { ply, ...knownOf(part) } },
      ...{ sharper, unread: part.sharper !== null && sharper === null },
      stored: part,
    };
  } catch {
    return "unreadable";
  }
}

/** What lies there. A piece that is not whole is left out of it: the others
 *  are as good as they were. `onRun`: the record names a run with a splat. */
export async function findRun(
  store: CheckedDraftFileStore,
  onRun: () => void = () => {},
): Promise<Found> {
  const found = await recordOf(store);
  if (found.kind === "older") return { kind: "newer" };
  if (found.kind === "damaged") return { kind: "damaged", id: null };
  if (found.kind !== "ok") return found;
  const { record } = found;
  // Begun again without a splat so far: there is nothing to come back to.
  if (record.parts.length === 0)
    return {
      kind: (await removeRun(store, record.run)) ? "none" : "unreadable",
    };
  onRun();
  const parts: FoundPart[] = [];
  for (const part of record.parts) {
    const read = await readPart(store, part);
    if (read === "unreadable") return { kind: "unreadable" };
    if (read !== null) parts.push(read);
  }
  const [first] = parts;
  if (first === undefined) return { kind: "damaged", id: record.run };
  const { file, bytes } = record.recording ?? { file: null, bytes: 0 };
  const zip = file === null ? "absent" : await store.read(file);
  if (zip === "failed") return { kind: "unreadable" };
  const recording = zip === "absent" || zip.size !== bytes ? null : zip;
  const { leftOut, tries, log } = record;
  const begun = new Set([...parts, ...leftOut].map(({ number }) => number));
  const waits =
    parts.some(({ splat, sharper }) => (sharper ?? splat).over === null) ||
    (recording !== null &&
      plannedNumbers(first.start).some((n) => !begun.has(n)));
  const run: FoundRun = {
    ...{ id: record.run, parts, leftOut, recording },
    ...{ stopped: waits ? tries + 1 : 0, log },
  };
  return { kind: "found", run };
}

/** A piece's start as a file no record names yet; null when it could not be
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

/** Writes `record`; it can have landed when its write reported an error. */
async function writeRecord(
  store: CheckedDraftFileStore,
  record: RunRecord,
): Promise<"kept" | "not" | "unknown"> {
  const text = JSON.stringify(record);
  if (await store.put(RECORD, text)) return "kept";
  const now = await recordOf(store);
  if (now.kind === "unreadable") return "unknown";
  return now.kind === "ok" && JSON.stringify(now.record) === text
    ? "kept"
    : "not";
}

/** One piece's newest splat, and what the record says beside it. */
export interface SplatWrite {
  /** It is the longer run's, and goes beside the first one, which must be on
   *  the disk already. */
  readonly longer: boolean;
  /** The run's own name. */
  readonly id: string;
  readonly number: number;
  readonly start: StoredStart;
  readonly splat: KeptSplat;
  readonly leftOut: readonly LeftOut[];
  /** Whether pieces are still to begin once this is stored; the recording
   *  goes with the last of them. */
  readonly more: boolean;
  readonly log: string;
  /** The other run whose place it may take. */
  readonly replaces: string | null;
  /** Files no record names yet that must stay. */
  readonly spared?: readonly string[];
}

/** Stores a piece's newest splat in place of its older one, beside the run's
 *  other pieces, and the longer run's beside the first one; or as the first of a run in place of a damaged record or of
 *  the run `replaces`. */
export async function writeSplat(
  store: CheckedDraftFileStore,
  w: SplatWrite,
): Promise<KeepOutcome> {
  const found = await recordOf(store);
  const refusal = refusalOf(found, [w.id, w.replaces]);
  if (refusal !== null) return refusal;
  const own =
    found.kind === "ok" && found.record.run === w.id ? found.record : null;
  const { ply } = w.splat;
  const { start, startBytes, textBytes } = w.start;
  const written: SplatRecord = {
    ...{ splat: `${crypto.randomUUID()}.ply`, splatBytes: ply.size },
    ...knownOf(w.splat),
  };
  const was = own?.parts.find((p) => p.number === w.number);
  // Without a first one beside it nobody could tell it from one.
  if (w.longer && was === undefined) return "storage-failed";
  const part: PartRecord =
    w.longer && was !== undefined
      ? { ...was, sharper: written }
      : {
          ...{ number: w.number, start, startBytes, textBytes },
          ...{ ...written, sharper: null },
        };
  const others = (own?.parts ?? []).filter((p) => p.number !== w.number);
  const record: RunRecord = {
    ...{ version: RUN_VERSION, run: w.id },
    parts: [...others, part].sort((a, b) => a.number - b.number),
    leftOut: w.leftOut,
    recording: w.more ? (own?.recording ?? null) : null,
    ...{ tries: 0, log: w.log },
  };
  // One that would not read back must not take the place of one that does.
  if (
    judgeRecord(JSON.stringify(record), RUN_READERS, RUN_VERSION).kind !== "ok"
  )
    return "not-allowed";
  if (!(await store.put(written.splat, ply))) {
    await store.remove(written.splat);
    return "storage-failed";
  }
  const landed = await writeRecord(store, record);
  if (landed === "kept") {
    await sweep(store, w.spared);
    return "kept";
  }
  // Taking the splat back where the record may name it would lose both.
  if (landed === "not") await store.remove(written.splat);
  return "storage-failed";
}

/** The record when it is that of the run `id`. */
async function ownRecord(
  store: CheckedDraftFileStore,
  id: string,
): Promise<RunRecord | null> {
  const found = await recordOf(store);
  return found.kind === "ok" && found.record.run === id ? found.record : null;
}

/** Changes what is noted of the run, then deletes what is no longer named. */
export async function noteRun(
  store: CheckedDraftFileStore,
  id: string,
  change: (was: RunRecord) => Partial<Omit<RunRecord, "version" | "run">>,
  spared: readonly string[] = [],
): Promise<KeepOutcome> {
  const was = await ownRecord(store, id);
  if (was === null) return "storage-failed";
  const record = { ...was, ...change(was) };
  if ((await writeRecord(store, record)) !== "kept") return "storage-failed";
  if (filesOf(record).join() !== filesOf(was).join())
    await sweep(store, spared);
  return "kept";
}

/** Stores the recording, for the pieces that wait. */
export async function writeRecording(
  store: CheckedDraftFileStore,
  id: string,
  zip: Blob,
  spared: readonly string[] = [],
): Promise<KeepOutcome> {
  const file = `${crypto.randomUUID()}.zip`;
  const recording = { file, bytes: zip.size };
  const outcome = (await store.put(file, zip))
    ? await noteRun(store, id, () => ({ recording }), spared)
    : "storage-failed";
  // The record may name it all the same, so the disk is asked.
  if (outcome !== "kept") await sweep(store, spared);
  return outcome;
}

/** Deletes the run `id`, its record first; another run stays. False when it
 *  may still be there. */
export async function removeRun(
  store: CheckedDraftFileStore,
  id: string,
): Promise<boolean> {
  if ((await ownRecord(store, id)) === null)
    return (await recordOf(store)).kind !== "unreadable";
  await store.remove(RECORD);
  if ((await recordOf(store)).kind !== "none") return false;
  await sweep(store);
  return true;
}
