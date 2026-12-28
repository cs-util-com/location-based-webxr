/**
 * The calculation of one piece of a walk, one way for every app: which photos
 * it takes and in which order, the most pixels a phone holds, the time limit,
 * and how far it is. Two ways would give positions for the same piece that do
 * not fit each other.
 *
 * @see photo-poses-piece.ts.md
 */

import {
  photoPosesLimitMs,
  requestPhotoPoses,
  type PhotoPosesJob,
  type PhotoPosesOutcome,
  type PhotoPosesProgress,
  type PhotoPosesReport,
  type PhotoPosesWorkerLike,
} from './photo-poses.js';

/** The most pixels of all photos together a phone calculates with. The pose
 *  worker holds every photo in grey, a byte for each, until it ends, and a
 *  phone that runs out of memory takes the page and what it has not saved
 *  along. 300 photos of 432 x 960 are 124 million. Not measured on a phone. */
export const HANDHELD_PIXELS = 250_000_000;

/** One photo's part in a piece: its index in the walk's captures, and whether
 *  it is trained on (or held out, to measure the quality). */
interface PieceFrame {
  readonly frame: number;
  readonly train: boolean;
}

/** The photos of a window of `planWindows`: those it trains on and those held
 *  out, in walk order, each once. */
export function pieceFrames(window: {
  readonly train: readonly number[];
  readonly holdouts: readonly number[];
}): readonly PieceFrame[] {
  const train = new Set(window.train);
  return [...new Set([...window.train, ...window.holdouts])]
    .sort((a, b) => a - b)
    .map((frame) => ({ frame, train: train.has(frame) }));
}

/** A photo of the piece as it was recorded. */
export interface PieceShot {
  /** Raw WebXR: metres, and `[x, y, z, w]`. */
  readonly pose: {
    readonly position: ArrayLike<number>;
    readonly rotation: ArrayLike<number>;
  };
  readonly train: boolean;
}

export interface WalkPiece {
  /** In the order of `pieceFrames`. */
  readonly shots: readonly PieceShot[];
  /** The photo files, one per shot. */
  readonly photos: readonly Blob[];
  /** The projection they were taken with (16 numbers, column-major). */
  readonly projection: ArrayLike<number>;
}

interface PhotoSize {
  readonly width: number;
  readonly height: number;
}

export type PieceResult =
  | (Extract<PhotoPosesOutcome, { used: true }> & {
      /** The size of the photo files, whose pixels the lens is in. */
      readonly photoSize: PhotoSize;
    })
  | {
      readonly used: false;
      /** For a log. */
      readonly why: string;
      readonly report: PhotoPosesReport | null;
    };

export interface PieceCalculationDeps {
  /** Starts the pose worker, from an address of its own. */
  readonly spawn: () => PhotoPosesWorkerLike;
  /** The size of a photo as a file. */
  readonly photoSize: (photo: Blob) => Promise<PhotoSize>;
  /** The most pixels of all photos together; no cap without. */
  readonly maxPixels?: number;
}

export interface PieceCalculationHooks {
  readonly signal: AbortSignal;
  /** How far it is, 0 to 1, never less than before. */
  readonly onFraction: (fraction: number) => void;
}

/** Where each part of the calculation begins and ends on its bar. A guess at
 *  its part of the time: the search for points takes most of it. */
const PART_SPAN: Readonly<
  Record<PhotoPosesProgress['part'], readonly [number, number]>
> = {
  reading: [0, 0.1],
  points: [0.1, 0.65],
  matching: [0.65, 0.8],
  solving: [0.8, 0.95],
  placing: [0.95, 1],
};

function fractionOf({ part, done, total }: PhotoPosesProgress): number {
  const [from, to] = PART_SPAN[part];
  const within = total > 0 ? Math.min(1, Math.max(0, done / total)) : 0;
  return from + (to - from) * within;
}

function jobOf({ shots, photos, projection }: WalkPiece): PhotoPosesJob {
  return {
    photos: shots.map((shot, index) => ({
      index,
      image: photos[index] ?? new Blob(),
      position: shot.pose.position,
      rotation: shot.pose.rotation,
      heldOut: !shot.train,
    })),
    projection,
  };
}

/**
 * Calculates `piece` in a worker of its own, which has ended before the
 * promise resolves. Never rejects: whatever goes wrong comes back as not used,
 * with the reason. A stop ends the worker at once.
 */
export async function calculatePiece(
  piece: WalkPiece,
  deps: PieceCalculationDeps,
  { signal, onFraction }: PieceCalculationHooks
): Promise<PieceResult> {
  try {
    const { photos } = piece;
    const [one] = photos;
    const size = one === undefined ? null : await deps.photoSize(one);
    const pixels = size === null ? 0 : photos.length * size.width * size.height;
    if (pixels > (deps.maxPixels ?? Infinity)) {
      return {
        used: false,
        why: 'the photos have too many pixels for this device',
        report: null,
      };
    }
    let shown = 0;
    const outcome = await requestPhotoPoses(deps.spawn, jobOf(piece), {
      signal,
      timeLimitMs: photoPosesLimitMs(photos.length),
      onProgress: (p) => {
        // A second solve begins its part again.
        shown = Math.max(shown, fractionOf(p));
        onFraction(shown);
      },
    });
    if (!outcome.used) {
      return {
        used: false,
        why: `${outcome.reason} (${outcome.message})`,
        report: outcome.report,
      };
    }
    return size === null
      ? { used: false, why: 'no photos', report: outcome.report }
      : { ...outcome, photoSize: size };
  } catch (err) {
    return {
      used: false,
      why: err instanceof Error ? err.message : String(err),
      report: null,
    };
  }
}
