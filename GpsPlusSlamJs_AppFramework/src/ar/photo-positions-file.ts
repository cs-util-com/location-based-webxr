/**
 * The file of a recording's zip that keeps the photo positions calculated
 * after the recording, so that no other device has to calculate them again.
 * One entry per piece of the walk (`walk-windows.ts`): its photos with their
 * corrected poses, and the lens those poses belong to.
 *
 * The file can come from anywhere, so the reader checks every value and
 * answers with a refusal, never a throw. Pure: text in, text out.
 *
 * @see photo-positions-file.ts.md
 */

import type { PhotoPose, PhotoPosesLens } from 'gps-plus-slam-js';

import { PHOTO_POSITIONS_DIR } from '../storage/file-system-utils.js';
import {
  isFiniteNumber,
  isFiniteTuple,
  isJsonObject,
} from '../utils/json-guards.js';

/** The format this module writes and reads. */
const FORMAT = 1;

/** The file's entry, relative to the recording's folder in the zip. */
export const PHOTO_POSITIONS_ENTRY = `${PHOTO_POSITIONS_DIR}/${String(FORMAT)}.json`;

/**
 * The number of the calculation this version makes. It is raised when a new
 * library version gives other positions for the same photos: an app then
 * calculates anew instead of using stored ones of another number.
 */
export const PHOTO_POSITIONS_CALCULATION = 1;

/** How large a file may be. A photo takes about 250 characters, so a walk of
 *  30,000 photos fits; a piece has about 340 photos, more only where the
 *  person stood still for long. */
export const PHOTO_POSITIONS_LIMITS = Object.freeze({
  maxChars: 8_000_000,
  maxPieces: 1000,
  maxPhotosPerPiece: 5000,
});

const MAX_FILE_NAME = 1000;
const MAX_LIBRARY = 100;

/** How far a rotation's length may be from 1. A float32 one is off by about
 *  1e-7; at 1e-4 a point 10 m away moves by 2 mm. */
const UNIT_TOLERANCE = 1e-4;

/** One photo's corrected pose, as `requestPhotoPoses` gives it. */
export interface StoredPhotoPosition extends Omit<PhotoPose, 'index'> {
  /** The photo's file as its capture names it (`images/frame-000001.jpg`),
   *  relative to the recording's folder. Only compared, never opened. */
  readonly file: string;
}

/** One piece of the walk whose calculated positions were usable. */
export interface PhotoPositionsPiece {
  /** The lens these poses belong to; they are right only together. */
  readonly lens: PhotoPosesLens;
  /** The size of the photo files the lens is in pixels of. A copy of the
   *  recording with smaller photos needs the lens scaled by it. */
  readonly photoSize: { readonly width: number; readonly height: number };
  readonly photos: readonly StoredPhotoPosition[];
}

export interface PhotoPositions {
  /** Which calculation made them (`PHOTO_POSITIONS_CALCULATION`). */
  readonly calculation: number;
  /** The library's version, for a person who looks for a fault. */
  readonly library: string;
  readonly pieces: readonly PhotoPositionsPiece[];
}

export type PhotoPositionsRead =
  | { readonly kind: 'read'; readonly positions: PhotoPositions }
  /** Written in another format: not damaged, but not readable here. */
  | { readonly kind: 'other-format'; readonly format: number }
  /** `reason` is a sentence. */
  | { readonly kind: 'refused'; readonly reason: string };

/** A refusal carried out of the checks; caught in `readPhotoPositions`. */
class Refusal extends Error {}

function check(ok: boolean, what: string): asserts ok {
  if (!ok) throw new Refusal(`The photo positions ${what}.`);
}

/**
 * The text of `positions` as a file. Throws a RangeError for positions that
 * could not be read back (a NaN, a photo twice in a piece, past a limit).
 */
export function writePhotoPositions(positions: PhotoPositions): string {
  const text = JSON.stringify({
    format: FORMAT,
    calculation: positions.calculation,
    library: positions.library,
    pieces: positions.pieces.map(({ lens, photoSize, photos }) => ({
      lens: {
        fx: lens.fx,
        fy: lens.fy,
        cx: lens.cx,
        cy: lens.cy,
        k: lens.k,
        k2: lens.k2,
      },
      photoSize: { width: photoSize.width, height: photoSize.height },
      photos: photos.map((p) => ({
        file: p.file,
        position: p.position,
        rotation: p.rotation,
        heldOut: p.heldOut,
        carried: p.carried,
      })),
    })),
  });
  const read = readPhotoPositions(text);
  if (read.kind !== 'read') {
    throw new RangeError(
      read.kind === 'refused' ? read.reason : 'The format cannot be read.'
    );
  }
  return text;
}

/** The positions in `text`, or why there are none. Never throws. */
export function readPhotoPositions(text: string): PhotoPositionsRead {
  try {
    check(text.length <= PHOTO_POSITIONS_LIMITS.maxChars, 'are too large');
    const file = parsed(text);
    check(isJsonObject(file), 'are not a JSON object');
    const { format, calculation, library, pieces } = file;
    check(isFiniteNumber(format), 'name no format');
    if (format !== FORMAT) return { kind: 'other-format', format };
    check(isPositiveWhole(calculation), 'name no calculation');
    check(
      typeof library === 'string' && library.length <= MAX_LIBRARY,
      'name no library version'
    );
    check(Array.isArray(pieces), 'have no list of pieces');
    check(
      pieces.length <= PHOTO_POSITIONS_LIMITS.maxPieces,
      'have too many pieces'
    );
    return {
      kind: 'read',
      positions: { calculation, library, pieces: pieces.map(pieceOf) },
    };
  } catch (err) {
    if (err instanceof Refusal) return { kind: 'refused', reason: err.message };
    throw err;
  }
}

function isPositiveWhole(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 1;
}

function parsed(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new Refusal('The photo positions are not JSON.');
  }
}

function pieceOf(piece: unknown, index: number): PhotoPositionsPiece {
  const at = `in piece ${String(index + 1)}`;
  check(isJsonObject(piece), `have no content ${at}`);
  const { photos } = piece;
  check(Array.isArray(photos) && photos.length > 0, `have no photos ${at}`);
  check(
    photos.length <= PHOTO_POSITIONS_LIMITS.maxPhotosPerPiece,
    `have too many photos ${at}`
  );
  const seen = new Set<string>();
  return {
    lens: lensOf(piece.lens, at),
    photoSize: photoSizeOf(piece.photoSize, at),
    photos: photos.map((photo: unknown, i) => {
      const stored = photoOf(photo, `in photo ${String(i + 1)} ${at}`);
      check(!seen.has(stored.file), `have a photo twice ${at}`);
      seen.add(stored.file);
      return stored;
    }),
  };
}

function lensOf(lens: unknown, at: string): PhotoPosesLens {
  check(isJsonObject(lens), `have no lens ${at}`);
  const { fx, fy, cx, cy, k, k2 } = lens;
  check(
    isFiniteNumber(fx) &&
      isFiniteNumber(fy) &&
      isFiniteNumber(cx) &&
      isFiniteNumber(cy) &&
      isFiniteNumber(k) &&
      isFiniteNumber(k2),
    `have a lens value that is no number ${at}`
  );
  check(fx > 0 && fy > 0, `have a lens without a focal length ${at}`);
  return { fx, fy, cx, cy, k, k2 };
}

function photoSizeOf(
  size: unknown,
  at: string
): PhotoPositionsPiece['photoSize'] {
  check(isJsonObject(size), `do not say how large the photos are ${at}`);
  const { width, height } = size;
  check(
    isPositiveWhole(width) && isPositiveWhole(height),
    `have an impossible photo size ${at}`
  );
  return { width, height };
}

function photoOf(photo: unknown, at: string): StoredPhotoPosition {
  check(isJsonObject(photo), `have no content ${at}`);
  const { file, position, rotation, heldOut, carried } = photo;
  check(
    typeof file === 'string' && file !== '' && file.length <= MAX_FILE_NAME,
    `have no usable file name ${at}`
  );
  check(
    isFiniteTuple<StoredPhotoPosition['position']>(position, 3),
    `have no valid position ${at}`
  );
  check(
    isFiniteTuple<StoredPhotoPosition['rotation']>(rotation, 4) &&
      Math.abs(Math.hypot(...rotation) - 1) <= UNIT_TOLERANCE,
    `have no valid rotation ${at}`
  );
  check(
    typeof heldOut === 'boolean' && typeof carried === 'boolean',
    `do not say how the photo was used ${at}`
  );
  return { file, position, rotation, heldOut, carried };
}
