/**
 * Calculates the exact photo positions of a finished recording while its
 * summary is on the screen, and adds them to its zip: piece by piece from the
 * file on the disk, one worker at a time, one write at the end.
 *
 * The browser copy of the recording waits for this job. It is released once,
 * at the end, and only when the zip is known to be whole.
 *
 * @see photo-positions-job.ts.md
 */

import type { UnknownAction } from '@reduxjs/toolkit';
import {
  calculatePiece,
  type PieceCalculationDeps,
} from 'gps-plus-slam-app-framework/ar/photo-poses-piece';
import {
  PHOTO_POSITIONS_CALCULATION,
  writePhotoPositions,
  type PhotoPositionsPiece,
} from 'gps-plus-slam-app-framework/ar/photo-positions-file';
import type { Matrix4 } from 'gps-plus-slam-app-framework/core';
import { createLogger } from 'gps-plus-slam-app-framework/utils/logger';
import {
  photoPositionsEnded,
  photoPositionsProgressed,
  photoPositionsSaving,
  photoPositionsStarted,
} from '../state/photo-positions-slice';
import {
  addPhotoPositions,
  comparedWhole,
  unchangedFile,
  type AddPositionsOutcome,
  type WrittenZip,
} from './add-photo-positions';
import {
  readPiecePhotos,
  readWalkPieces,
  type PieceToCalculate,
} from './walk-pieces';

const log = createLogger('PhotoPositionsJob');

/** The recording whose positions are calculated, and what waits for the end. */
export interface PhotoPositionsRequest {
  readonly sessionName: string;
  readonly zip: WrittenZip;
  readonly dispatch: (action: UnknownAction) => unknown;
  /** The zip has the positions now: share this file from here on. */
  readonly onAdded: (file: File, fileCount: number) => void;
  /** The zip of `size` bytes is whole, so the browser copy may go. Called at
   *  most once, and never while the zip is in doubt. */
  readonly release: (size: number) => Promise<void>;
  /** Keeps what the browser copy lacks of `zip` before the zip is written to.
   *  Rejects when it is not all kept. */
  readonly keepZipOnly: (zip: Blob) => Promise<void>;
}

/** What the page gives every job. */
export interface PhotoPositionsEnv {
  readonly calculation: PieceCalculationDeps;
  /** The library's version, written into the file for a person who looks for
   *  a fault. */
  readonly libraryVersion: () => string;
  readonly estimate: () => Promise<StorageEstimate | undefined>;
  /** Keeps the screen on until `end`. */
  readonly keepAwake: () => { readonly end: () => void };
  /** Whether closing the page asks first: true while the zip is written. */
  readonly warnOnLeave: (on: boolean) => void;
}

export interface PhotoPositionsJob {
  /** Ends the calculation and writes the pieces that are finished. */
  readonly skip: () => void;
  /** Ends the calculation and writes nothing. A comparison of the zip that
   *  still runs stops, and the browser copy stays then. Without effect once
   *  the write has begun: a write is never cut short. */
  readonly end: () => void;
  /** Resolves once the job is over, the release of the browser copy included;
   *  never rejects. */
  readonly settled: Promise<void>;
}

const LIBRARY_UNKNOWN = 'unknown';

/** The file's text for the pieces that can be stored, or null when none can.
 *  Each piece is checked alone, so that a bad one does not cost the others. */
function textOf(
  pieces: readonly PhotoPositionsPiece[],
  libraryVersion: () => string
): string | null {
  let library = LIBRARY_UNKNOWN;
  try {
    library = libraryVersion();
  } catch (err) {
    log.warn('The version of the library is not known:', err);
  }
  const write = (some: readonly PhotoPositionsPiece[]): string =>
    writePhotoPositions({
      calculation: PHOTO_POSITIONS_CALCULATION,
      library,
      pieces: some,
    });
  const good = pieces.filter((piece) => {
    try {
      write([piece]);
      return true;
    } catch (err) {
      log.warn('A piece cannot be stored:', err);
      return false;
    }
  });
  return good.length === 0 ? null : write(good);
}

/** Starts the calculation. It ends by itself, by `skip` or by `end`. */
export function startPhotoPositionsJob(
  request: PhotoPositionsRequest,
  env: PhotoPositionsEnv
): PhotoPositionsJob {
  const { sessionName, zip, dispatch } = request;
  const stop = new AbortController();
  /** Aborted by `end` alone: what is finished is not written, and a comparison
   *  that runs stops. */
  const left = new AbortController();
  /** All of the zip compared with what Stop wrote, once something about it was
   *  not as it should be; its size and time do not release the browser copy
   *  then. */
  let compared: Promise<AddPositionsOutcome> | null = null;

  /**
   * The zip on the disk is in doubt: reading it threw, or it gave no pieces or
   * a piece nothing, which a damaged byte does too. It is compared at once,
   * beside the calculation, so that a person who goes on later rarely meets
   * it. One comparison answers for every doubt, since it reads every byte.
   */
  function doubt(why: string): void {
    compared ??= comparedWhole(zip, why, left.signal);
  }

  /** Whether what only the zip has is kept. Not twice: a second try that
   *  fails takes away what the first one kept. */
  let zipOnlyKept = false;
  async function keepZipOnly(built: Blob): Promise<void> {
    await request.keepZipOnly(built);
    zipOnlyKept = true;
  }

  /** Notes what reading the zip threw, unless a stop did it. */
  function noteFault(what: string, err: unknown): void {
    log.info(`${what}:`, err);
    if (stop.signal.aborted && err === stop.signal.reason) return;
    doubt(`${what}: ${err instanceof Error ? err.message : String(err)}`);
  }

  async function calculateOne(
    file: File,
    { files, shots }: PieceToCalculate,
    projection: Matrix4,
    onFraction: (fraction: number) => void
  ): Promise<PhotoPositionsPiece | null> {
    const photos = await readPiecePhotos(file, files, stop.signal);
    const result = await calculatePiece(
      { shots, photos, projection },
      env.calculation,
      { signal: stop.signal, onFraction }
    );
    if (!result.used) {
      log.info(`A piece keeps its recorded positions: ${result.why}`);
      if (!stop.signal.aborted) doubt(result.why);
      return null;
    }
    return {
      lens: result.lens,
      photoSize: result.photoSize,
      photos: result.photos.map(({ index, ...pose }) => ({
        file: files[index] ?? '',
        ...pose,
      })),
    };
  }

  /** Every piece into `finished`, until the end or a stop. */
  async function calculate(finished: PhotoPositionsPiece[]): Promise<void> {
    const file = await unchangedFile(zip);
    if (file === null) return;
    const walk = await readWalkPieces(file, stop.signal);
    if (walk.kind === 'none') {
      log.info(`No positions to calculate: ${walk.why}`);
      // An action that is no JSON any more is skipped by its reader, so a
      // damaged walk can look like one without depth.
      doubt(walk.why);
      return;
    }
    const { pieces, projection } = walk;
    for (const [i, piece] of pieces.entries()) {
      if (stop.signal.aborted) return;
      const onFraction = (fraction: number): void => {
        dispatch(
          photoPositionsProgressed({
            sessionName,
            piece: i + 1,
            pieces: pieces.length,
            fraction,
          })
        );
      };
      onFraction(0);
      try {
        const done = await calculateOne(file, piece, projection, onFraction);
        if (done !== null) finished.push(done);
      } catch (err) {
        // One photo that cannot be read costs its piece, not the later ones.
        noteFault(`Piece ${i + 1} cannot be read`, err);
      }
    }
  }

  /** The write. From here on nothing ends the job but its own end. */
  async function save(text: string): Promise<AddPositionsOutcome> {
    dispatch(photoPositionsSaving(sessionName));
    env.warnOnLeave(true);
    try {
      return await addPhotoPositions(zip, text, {
        estimate: env.estimate,
        keepZipOnly,
      });
    } finally {
      env.warnOnLeave(false);
    }
  }

  /** Releases the browser copy when the zip is whole, and says how it ended. */
  async function settle(outcome: AddPositionsOutcome): Promise<void> {
    log.info(
      `Photo positions: ${outcome.kind}${'why' in outcome ? ` (${outcome.why})` : ''}`
    );
    if (outcome.kind === 'added') {
      // First of all: until then nobody can leave.
      dispatch(photoPositionsEnded({ sessionName, phase: 'done' }));
      request.onAdded(outcome.file, outcome.fileCount);
      await request.release(outcome.file.size);
      return;
    }
    // What was proven at Stop holds only for a file nobody touched since.
    const whole =
      outcome.kind === 'not-written' && (await unchangedFile(zip)) !== null;
    dispatch(
      photoPositionsEnded({ sessionName, phase: whole ? 'kept' : 'failed' })
    );
    if (whole) await request.release(zip.size);
    // The next start would find this zip complete by its names and sizes. That
    // something is kept makes it compare the bytes; and only this page still
    // has the zip of Stop to keep it from.
    else if (!zipOnlyKept) await keepZipOnly(zip.blob);
  }

  async function run(): Promise<void> {
    let awake: ReturnType<PhotoPositionsEnv['keepAwake']> | null = null;
    let outcome: AddPositionsOutcome = {
      kind: 'not-written',
      why: 'no usable positions',
    };
    try {
      dispatch(photoPositionsStarted(sessionName));
      awake = env.keepAwake();
      const finished: PhotoPositionsPiece[] = [];
      try {
        await calculate(finished);
      } catch (err) {
        noteFault('The walk cannot be read', err);
      }
      // Before anything else can fail: what is wrong with the zip must be the
      // outcome then.
      if (compared !== null) outcome = await compared;
      // No await between this look at `left` and the start of the write.
      if (outcome.kind !== 'doubtful' && left.signal.aborted) {
        outcome = { kind: 'not-written', why: 'ended' };
      } else if (outcome.kind !== 'doubtful') {
        const text = textOf(finished, env.libraryVersion);
        if (text !== null) {
          outcome = { kind: 'doubtful', why: 'the write did not end' };
          outcome = await save(text);
        }
      }
    } catch (err) {
      log.error('The photo positions failed:', err);
    } finally {
      awake?.end();
    }
    try {
      await settle(outcome);
    } catch (err) {
      log.error('The end of the photo positions failed:', err);
    }
  }

  const settled = run();
  return {
    skip: () => stop.abort(),
    end: () => {
      left.abort();
      stop.abort();
    },
    settled,
  };
}
