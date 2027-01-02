/**
 * Reads a recorder zip into what a splat trainer needs: the camera
 * captures with their raw WebXR poses, one PINHOLE lens, the depth
 * samples, a census to show before any training, and a fingerprint that
 * ties later work to this exact file. Every refusal is a sentence a
 * creator can read; nothing here throws for a bad file.
 *
 * @see recording-reader.ts.md
 */

import type { Entry, FileEntry } from "@zip.js/zip.js";
import {
  selectWalkCaptures,
  type RecordedAction,
  type WalkCapture,
} from "gps-plus-slam-app-framework/ar/walk-captures";
import {
  ASPECT_TOL,
  lensFor,
  lensSampleOf,
  lensSpread,
  PROJ_TOL,
} from "gps-plus-slam-app-framework/ar/walk-lens";
import {
  PHOTO_POSITIONS_ENTRY,
  PHOTO_POSITIONS_LIMITS,
} from "gps-plus-slam-app-framework/ar/photo-positions-file";
import type { Matrix4 } from "gps-plus-slam-app-framework/core";
import type { DepthSample } from "gps-plus-slam-app-framework/state";
import { measurementsOfRecording } from "gps-plus-slam-app-framework/state/recording-measurements";
import {
  ArchiveLimitError,
  DecompressionBudget,
  loadActionsFromEntries,
  readZipEntryText,
  type ArchiveLimits,
} from "gps-plus-slam-app-framework/storage";
import { resolveArchiveLimits } from "gps-plus-slam-app-framework/storage/archive-limits";
import { DEPTH_SAMPLE_ACTION_TYPE } from "gps-plus-slam-app-framework/storage/depth-sample-codec";
import {
  isActionEntryName,
  RECORDING_DIRECTORY_LIMITS,
  withCappedZipEntries,
} from "gps-plus-slam-app-framework/storage/zip-reader";
import { isFiniteTuple } from "gps-plus-slam-app-framework/utils/json-guards";
import { interpolatingMedian } from "gps-plus-slam-app-framework/utils/median";
import type { PinholeIntrinsics } from "gps-plus-slam-app-framework/utils/pinhole-from-projection";

import {
  NEWEST_KNOWN_ODOM_COORD_VERSION,
  preflightCaptureJoin,
} from "../capture-geo-join.js";
import { tourFileKey } from "../tour-file-key.js";
import { recordingFoldersOf } from "../tour-read-set.js";
import { withZipBlobDirectory } from "../zip-blob.js";

/** What the page shows before any training; nothing here decodes a photo. */
interface SplatCensus {
  /** Captures kept: their photo is in the zip and has the frame size. */
  readonly frames: number;
  /** Captures skipped because the zip carries no photo for them. */
  readonly skippedFrames: number;
  /** Captures left out because their photo has another size than
   *  `frameWidth` x `frameHeight`, or no recorded one. */
  readonly otherSizeFrames: number;
  /** Length of the camera path through the kept captures, metres. */
  readonly pathM: number;
  /** Median step between consecutive kept captures, or null below two. */
  readonly medianSpacingM: number | null;
  /** Median time between consecutive kept captures, or null below two or
   *  when any of them carries no time. */
  readonly medianSpacingS: number | null;
  readonly frameWidth: number;
  readonly frameHeight: number;
  /** Depth samples carrying a projection matrix. */
  readonly depthSamples: number;
  /** Largest relative difference of any depth sample's lens elements
   *  from the first one's (see `PROJ_TOL`). */
  readonly projectionSpread: number;
  /** The recording format's era (`session.json` `odomCoordVersion`). */
  readonly era: number;
}

/** Ties later work (a resumed training) to this exact file. */
interface SplatFingerprint {
  readonly size: number;
  /** The File's last-modified time, or null for a plain Blob. */
  readonly lastModified: number | null;
  /** The recording's content key (`tourFileKey`): a hash of its file
   *  entries' names (relative to a shared wrapping folder), unpacked sizes
   *  and CRC-32s from the zip's directory, so a same-size change of
   *  content changes it too. The tour kit's own authored files and
   *  photo positions added after the recording are left out, so a tour and
   *  the recording under it share the key; a re-zip
   *  that adds or drops a wrapping folder keeps it, and so does a macOS
   *  Finder re-zip (its `__MACOSX/` and `._` entries are left out). */
  readonly contentKey: string;
}

export interface SplatInputs {
  /** Where the recording lies in the zip: empty, or with its slash. */
  readonly folder: string;
  readonly captures: readonly WalkCapture[];
  /** The lens, for photos of `census.frameWidth` x `census.frameHeight`. */
  readonly intrinsics: PinholeIntrinsics;
  /** The first depth sample's projection matrix, the lens's source. */
  readonly projectionMatrix: Matrix4;
  /** Every depth sample carrying a projection matrix, in recorded order. */
  readonly depthSamples: readonly DepthSample[];
  /** All actions of a recording in which something was measured, for
   *  `pieceMeasurements`; none of any other, so that they are let go. */
  readonly measuredActions: readonly RecordedAction[];
  readonly census: SplatCensus;
  readonly fingerprint: SplatFingerprint;
}

export type SplatInputsRead =
  | { readonly kind: "read"; readonly inputs: SplatInputs }
  | {
      readonly kind: "refused";
      readonly reason: string;
      /** Set for a refusal the page words on its own; absent otherwise. */
      readonly code?: ReadRefusalCode;
    };

/** A refusal the page names by code: `no-depth`, a recording with no
 *  depth samples at all. */
export type ReadRefusalCode = "no-depth";

/** How the refusal of a zip with several recordings starts; their folders
 *  follow in brackets. The run's log leaves those out. */
const SEVERAL_RECORDINGS = "This zip holds more than one recording";

/** A refusal carried out of the reading steps; caught at the boundary. */
class Refusal extends Error {
  constructor(
    message: string,
    readonly code?: ReadRefusalCode,
  ) {
    super(message);
  }
}

/**
 * Read `file` (a recorder zip) into the trainer's inputs, or say in words
 * why it cannot be trained. `limits` tightens the archive caps (tests).
 * The defaults are the framework's, with a recording's directory caps
 * (`RECORDING_DIRECTORY_LIMITS`, the replay path's): a recording holds one
 * entry per action and per image, past the tour default within an hour.
 * The zip is read lazily: its directory, `session.json` and the action
 * stream, never a photo.
 * `onProgress` hears how many text entries are read of a total known
 * before the first: (0, total) first, then one step per entry, ending at
 * (total, total) once all are read.
 */
export async function readSplatInputs(
  file: Blob,
  options: {
    readonly limits?: Partial<ArchiveLimits>;
    readonly onProgress?: ReadProgress;
  } = {},
): Promise<SplatInputsRead> {
  // Outside the refusals on purpose: a cap of 0 or NaN is a configuration
  // mistake that throws, not a bad file. One budget serves every read of
  // this archive, bounding what it may inflate in total.
  const limits = resolveArchiveLimits({
    ...RECORDING_DIRECTORY_LIMITS,
    ...options.limits,
  });
  const budget = DecompressionBudget.forArchive(file.size, limits);
  try {
    return {
      kind: "read",
      inputs: await readInputs(file, limits, budget, options.onProgress),
    };
  } catch (err) {
    if (err instanceof Refusal && err.code !== undefined) {
      return { kind: "refused", reason: err.message, code: err.code };
    }
    if (err instanceof Refusal || err instanceof ArchiveLimitError) {
      return { kind: "refused", reason: err.message };
    }
    const detail = err instanceof Error ? err.message : String(err);
    return {
      kind: "refused",
      reason: `The recording could not be read (${detail}).`,
    };
  }
}

/** Text entries read so far, of the total to read. */
export type ReadProgress = (done: number, total: number) => void;

async function readInputs(
  file: Blob,
  limits: ArchiveLimits,
  budget: DecompressionBudget,
  onProgress: ReadProgress | undefined,
): Promise<SplatInputs> {
  if (file.size > limits.maxArchiveBytes) {
    throw new ArchiveLimitError(
      "archive-bytes",
      limits.maxArchiveBytes,
      file.size,
    );
  }
  // Only a failure to LIST the entries means the file is no zip; one
  // while reading them keeps its own words.
  let listed = false;
  try {
    return await withCappedZipEntries(
      file,
      (entries) => {
        listed = true;
        return readEntries(file, entries, limits, budget, onProgress);
      },
      limits,
    );
  } catch (err) {
    if (listed || err instanceof ArchiveLimitError) throw err;
    throw new Refusal("This file is not a zip recording.");
  }
}

async function readEntries(
  file: Blob,
  entries: readonly Entry[],
  limits: ArchiveLimits,
  budget: DecompressionBudget,
  onProgress: ReadProgress | undefined,
): Promise<SplatInputs> {
  const files = entries.filter((e): e is FileEntry => !e.directory);
  const names = files.map((e) => e.filename);
  if (!names.some(isActionEntryName)) {
    throw new Refusal("This zip holds no recording (it has no actions).");
  }
  const folders = recordingFoldersOf(names);
  if (folders.length > 1) {
    throw new Refusal(
      `${SEVERAL_RECORDINGS} (${folders.map((f) => f || "the top level").join(", ")}). Give the trainer one recording at a time.`,
    );
  }
  const folder = folders[0] ?? "";
  // session.json and every action entry: what is read before a photo.
  const total = 1 + names.filter(isActionEntryName).length;
  let done = 0;
  const report = (): void => {
    try {
      onProgress?.(done, total);
    } catch {
      // A listener that throws must not refuse the recording.
    }
  };
  report();
  const readText = async (
    entry: FileEntry,
    maxBytes: number,
  ): Promise<string> => {
    const text = await readZipEntryText(
      entry,
      budget,
      Math.min(maxBytes, limits.maxTextEntryBytes),
    );
    if (done < total) {
      done++;
      report();
    }
    return text;
  };

  const era = await readEra(files, `${folder}session.json`, readText);
  const actions = (await loadActionsFromEntries(entries, readText)).map(
    (e) => e.action,
  );
  if (done < total) {
    done = total;
    report();
  }
  const preflight = preflightCaptureJoin(
    { odomCoordVersion: era },
    actions.map((a) => a.type),
  );
  if (!preflight.ok) throw new Refusal(asSentence(preflight.reason));
  if (typeof era !== "number" || era > NEWEST_KNOWN_ODOM_COORD_VERSION) {
    throw new Refusal(
      "The recording is newer than this page understands; open it in a newer version.",
    );
  }

  // Every later step (the plan, the lens, the training lists) reads this
  // one list, so a photo left out here is left out everywhere.
  const selected = selectWalkCaptures(actions, folder, new Set(names));
  if (selected.kind === "refused") throw new Refusal(selected.reason);
  const { captures, frame } = selected;
  const depthSamples = actions.flatMap((a) => lensSampleOf(a) ?? []);
  const reference = depthSamples[0]?.projectionMatrix;
  if (reference === undefined) {
    throw depthRefusal(actions);
  }
  const projectionSpread = depthSamples.reduce(
    (spread, s) => Math.max(spread, lensSpread(reference, s.projectionMatrix)),
    0,
  );
  if (projectionSpread > PROJ_TOL) {
    throw new Refusal(
      `The camera's lens changed during the recording: its projection differs by up to ${projectionSpread.toPrecision(2)}, more than the ${String(PROJ_TOL)} allowed.`,
    );
  }
  const lens = lensFor(reference, frame);
  if (lens.kind === "no-lens") {
    throw new Refusal("The recording's lens data cannot be used.");
  }
  if (lens.kind === "stretched") {
    throw new Refusal(
      `The recording's lens does not fit the shape of its photos (it would stretch them by ${stretchText(lens.stretch)}).`,
    );
  }

  return {
    folder,
    captures,
    intrinsics: lens.intrinsics,
    projectionMatrix: reference,
    depthSamples,
    measuredActions:
      measurementsOfRecording(actions).measurements.length > 0 ? actions : [],
    census: {
      frames: captures.length,
      skippedFrames: selected.skipped,
      otherSizeFrames: selected.otherSize,
      ...spacingOf(captures),
      frameWidth: frame.width,
      frameHeight: frame.height,
      depthSamples: depthSamples.length,
      projectionSpread,
      era,
    },
    fingerprint: {
      size: file.size,
      lastModified: file instanceof File ? file.lastModified : null,
      contentKey: await tourFileKey(files),
    },
  };
}

/** The era `session.json` declares, typed `unknown` on purpose: the file
 *  is hand-editable, and the era rule checks the type itself. */
async function readEra(
  files: readonly FileEntry[],
  name: string,
  readText: (entry: FileEntry, maxBytes: number) => Promise<string>,
): Promise<unknown> {
  const entry = files.find((e) => e.filename === name);
  if (entry === undefined) {
    throw new Refusal(
      "The recording has no session.json, so its format is unknown.",
    );
  }
  let meta: unknown;
  try {
    meta = JSON.parse(await readText(entry, Number.MAX_SAFE_INTEGER));
  } catch (err) {
    if (err instanceof ArchiveLimitError) throw err;
    throw new Refusal("The recording's session.json cannot be read.");
  }
  return typeof meta === "object" && meta !== null
    ? (meta as { odomCoordVersion?: unknown }).odomCoordVersion
    : undefined;
}

/** A stretch past the tolerance in words that never read as the
 *  tolerance itself: one decimal, or "just over 2 %" where one decimal
 *  would round down to it. */
function stretchText(stretch: number): string {
  const pct = (stretch * 100).toFixed(1);
  return Number(pct) > ASPECT_TOL * 100
    ? `${pct} %`
    : `just over ${String(ASPECT_TOL * 100)} %`;
}

/** Why no depth sample gave a lens: none recorded, none carrying the
 *  lens, or the lens there but the rest of every such sample unreadable. */
function depthRefusal(actions: readonly RecordedAction[]): Refusal {
  const depth = actions.filter((a) => a.type === DEPTH_SAMPLE_ACTION_TYPE);
  if (depth.length === 0) {
    return new Refusal(
      "This recording has no depth data, so the camera's lens is unknown. Record with depth on.",
      "no-depth",
    );
  }
  const withLens = depth.some((a) => {
    const s = a.payload as Partial<DepthSample> | null | undefined;
    return (
      typeof s === "object" &&
      s !== null &&
      isFiniteTuple(s.projectionMatrix, 16)
    );
  });
  return new Refusal(
    withLens
      ? "This recording's depth data carries the camera's lens, but its camera poses or depth points are unreadable, so the lens cannot be used."
      : "This recording's depth data does not include the camera's lens, so the lens is unknown. Recordings from a current recorder include it.",
  );
}

function spacingOf(captures: readonly WalkCapture[]): {
  pathM: number;
  medianSpacingM: number | null;
  medianSpacingS: number | null;
} {
  const steps: number[] = [];
  const gaps: number[] = [];
  for (let i = 1; i < captures.length; i++) {
    const a = captures[i - 1];
    const b = captures[i];
    if (a === undefined || b === undefined) continue;
    steps.push(
      Math.hypot(
        b.position[0] - a.position[0],
        b.position[1] - a.position[1],
        b.position[2] - a.position[2],
      ),
    );
    if (a.capturedAt !== null && b.capturedAt !== null) {
      gaps.push((b.capturedAt - a.capturedAt) / 1000);
    }
  }
  return {
    pathM: steps.reduce((sum, s) => sum + s, 0),
    medianSpacingM: steps.length === 0 ? null : interpolatingMedian(steps),
    // Every capture timed, or no time spacing: a gap across an untimed
    // capture would be two steps measured as one.
    medianSpacingS:
      gaps.length === 0 || gaps.length !== steps.length
        ? null
        : interpolatingMedian(gaps),
  };
}

/** A reason fragment as a sentence: capital first letter, full stop. */
function asSentence(reason: string): string {
  const text = reason.charAt(0).toUpperCase() + reason.slice(1);
  return text.endsWith(".") ? text : `${text}.`;
}

/**
 * The photos `entries` of the recording, in the order given, read through
 * one pass over the zip's directory. Rejects, naming it, when an entry is
 * missing; the archive's decompression budget bounds what the reads may
 * inflate together. The directory is listed under the recording's caps,
 * as in `readSplatInputs`.
 */
export function readRecordingPhotos(
  recording: Blob,
  entries: readonly string[],
): Promise<Blob[]> {
  return withZipBlobDirectory(
    recording,
    async (dir) => {
      const out: Blob[] = [];
      for (const name of entries) out.push(await dir.read(name));
      return out;
    },
    RECORDING_DIRECTORY_LIMITS,
  );
}

/**
 * The text of the photo positions stored in the recording that lies in
 * `folder`, or null without any. It is untrusted. Rejects when the entry is
 * larger than such a file may be, before it is all in memory, or cannot be
 * read.
 */
export function readRecordingPositions(
  recording: Blob,
  folder: string,
): Promise<string | null> {
  const name = `${folder}${PHOTO_POSITIONS_ENTRY}`;
  return withZipBlobDirectory(
    recording,
    async (dir) =>
      dir.names.includes(name)
        ? (await dir.read(name, PHOTO_POSITIONS_LIMITS.maxChars)).text()
        : null,
    RECORDING_DIRECTORY_LIMITS,
  );
}
