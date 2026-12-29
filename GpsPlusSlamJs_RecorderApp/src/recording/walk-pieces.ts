/**
 * What the calculation of the exact photo positions needs of a finished
 * recording, read from its zip on the disk: the pieces of the walk and the
 * projection its photos were taken with. The photos are read one piece at a
 * time, so that the zip is never in memory as a whole.
 *
 * @see walk-pieces.ts.md
 */

import type { FileEntry } from '@zip.js/zip.js';
import type { PieceShot } from 'gps-plus-slam-app-framework/ar/photo-poses-piece';
import {
  CAPTURE_ACTION,
  selectWalkCaptures,
  type RecordedAction,
} from 'gps-plus-slam-app-framework/ar/walk-captures';
import {
  lensFor,
  lensSampleOf,
  lensSpread,
  PROJ_TOL,
} from 'gps-plus-slam-app-framework/ar/walk-lens';
import { WALK_WINDOW_DEFAULTS } from 'gps-plus-slam-app-framework/ar/walk-window-settings';
import {
  pieceFrames,
  planWindows,
} from 'gps-plus-slam-app-framework/ar/walk-windows';
import type { Matrix4 } from 'gps-plus-slam-app-framework/core';
import { isSegmentingActionType } from 'gps-plus-slam-app-framework/state/segmenting-actions';
import {
  DecompressionBudget,
  loadActionsFromEntries,
  readZipEntryBlob,
  readZipEntryText,
} from 'gps-plus-slam-app-framework/storage';
import {
  isActionEntryName,
  RECORDING_DIRECTORY_LIMITS,
  withCappedZipEntries,
} from 'gps-plus-slam-app-framework/storage/zip-reader';
import { crc32 } from 'gps-plus-slam-app-framework/utils/crc32';
import { isRecord } from 'gps-plus-slam-app-framework/utils/json-guards';
import { isFileEntry } from './complete-zip';

/** One piece of the walk: its photos by their entry in the zip, and how each
 *  was recorded. */
export interface PieceToCalculate {
  readonly files: readonly string[];
  readonly shots: readonly PieceShot[];
}

export type WalkPieces =
  | {
      readonly kind: 'pieces';
      readonly pieces: readonly PieceToCalculate[];
      readonly projection: Matrix4;
    }
  /** The recorded positions stay. `why` is for the log. */
  | { readonly kind: 'none'; readonly why: string };

/** Carries a reason out of the steps; caught in `readWalkPieces`. */
class NoPieces extends Error {}

/** The photo a capture names, or null. */
function photoOf({ payload }: RecordedAction): string | null {
  return isRecord(payload) && typeof payload.imageFile === 'string'
    ? payload.imageFile
    : null;
}

/** The recording's captures, and the one lens they were taken with. Tells
 *  `onFault` what was not read as it was recorded. */
async function readActions(
  files: readonly FileEntry[],
  budget: DecompressionBudget,
  signal: AbortSignal,
  onFault: (fault: string) => void
): Promise<{ captures: RecordedAction[]; projection: Matrix4 }> {
  const captures: RecordedAction[] = [];
  let projection: Matrix4 | null = null;
  const names = new Set(files.map((e) => e.filename));
  const encoder = new TextEncoder();
  const entries = files
    .filter((e) => isActionEntryName(e.filename))
    .sort((a, b) => a.filename.localeCompare(b.filename));
  // One entry at a time: the depth points of a long walk take hundreds of
  // megabytes as objects, and only the first lens of them is needed.
  for (const entry of entries) {
    signal.throwIfAborted();
    const read = await loadActionsFromEntries([entry], async (e, maxBytes) => {
      const text = await readZipEntryText(e, budget, maxBytes);
      // A wrong letter can leave an action that only says something else.
      if (crc32(encoder.encode(text)) !== e.signature) {
        onFault(`${e.filename} is damaged`);
      }
      return text;
    });
    if (read.length === 0) onFault(`${entry.filename} is no action`);
    for (const { action } of read) {
      if (isSegmentingActionType(action.type)) {
        throw new NoPieces('the walk changed its coordinates on the way');
      }
      if (action.type === CAPTURE_ACTION) {
        captures.push(action);
        const photo = photoOf(action);
        if (photo !== null && !names.has(photo)) onFault(`${photo} is missing`);
      }
      const lens = lensSampleOf(action)?.projectionMatrix;
      if (lens === undefined) continue;
      projection ??= lens;
      if (lensSpread(projection, lens) > PROJ_TOL) {
        throw new NoPieces('the lens changed on the way');
      }
    }
  }
  if (projection === null) throw new NoPieces('no depth, so no lens');
  return { captures, projection };
}

/**
 * The pieces of the recording in `zip`, cut by the rule every app shares, and
 * the projection. A recording the splat page would refuse gives none. Rejects
 * when the zip cannot be read, and on a stop.
 *
 * `onFault` is told at once, and only once, when something was not read as it
 * was recorded (an action that is damaged or cannot be used, a photo the zip
 * lacks): the page can die, or be left, while the rest is read. Then the zip
 * is in doubt; a walk without pieces alone is no reason for that.
 */
export async function readWalkPieces(
  zip: Blob,
  signal: AbortSignal,
  onFault: (fault: string) => void
): Promise<WalkPieces> {
  let told = false;
  try {
    return await withCappedZipEntries(
      zip,
      async (entries) => {
        const files = entries.filter(isFileEntry);
        const budget = DecompressionBudget.forArchive(zip.size);
        const { captures, projection } = await readActions(
          files,
          budget,
          signal,
          (what) => {
            if (told) return;
            told = true;
            onFault(what);
          }
        );
        const walk = selectWalkCaptures(
          captures,
          '',
          new Set(files.map((e) => e.filename))
        );
        if (walk.kind === 'refused') throw new NoPieces(walk.reason);
        const lens = lensFor(projection, walk.frame);
        if (lens.kind !== 'fits') {
          throw new NoPieces(`the lens does not fit the photos (${lens.kind})`);
        }
        const pieces = planWindows(walk.captures, WALK_WINDOW_DEFAULTS)
          .windows.map(pieceFrames)
          .map((frames) =>
            frames.flatMap(({ frame, train }) => {
              const pose = walk.captures[frame];
              return pose === undefined ? [] : [{ pose, train }];
            })
          )
          .map((shots) => ({ files: shots.map((s) => s.pose.entry), shots }));
        return { kind: 'pieces', pieces, projection };
      },
      RECORDING_DIRECTORY_LIMITS
    );
  } catch (err) {
    if (err instanceof NoPieces) {
      return { kind: 'none', why: err.message };
    }
    throw err;
  }
}

/** The photos `files` of the recording in `zip`, in that order. Rejects when
 *  one is missing or cannot be read, and on a stop. */
export function readPiecePhotos(
  zip: Blob,
  files: readonly string[],
  signal: AbortSignal
): Promise<Blob[]> {
  return withCappedZipEntries(
    zip,
    async (entries) => {
      const byName = new Map(
        entries.filter(isFileEntry).map((e) => [e.filename, e])
      );
      const budget = DecompressionBudget.forArchive(zip.size);
      const photos: Blob[] = [];
      for (const name of files) {
        signal.throwIfAborted();
        const entry = byName.get(name);
        if (entry === undefined) throw new Error(`the zip has no ${name}`);
        photos.push(await readZipEntryBlob(entry, budget, 'image/jpeg'));
      }
      return photos;
    },
    RECORDING_DIRECTORY_LIMITS
  );
}
