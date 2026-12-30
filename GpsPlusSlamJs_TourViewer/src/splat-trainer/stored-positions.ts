/**
 * Whether stored photo positions (`photo-positions/1.json` of a recording, or
 * what the browser kept) hold for the piece about to train. They can come from
 * anywhere: only those of the same calculation and exactly the same photos
 * fit, and none that lies impossibly far from where its photo was recorded.
 * Pure.
 *
 * @see stored-positions.ts.md
 */

import {
  PHOTO_POSITIONS_CALCULATION,
  type PhotoPositionsPiece,
  readPhotoPositions,
  writePhotoPositions,
} from "gps-plus-slam-app-framework/ar/photo-positions-file";

import type { CameraPose } from "./splat-inputs.js";

/** A photo of the walk as it was recorded. */
export interface RecordedPhoto {
  /** As its capture names it: relative to the recording's folder. */
  readonly file: string;
  readonly heldOut: boolean;
  readonly pose: CameraPose;
}

export type StoredPiece =
  | {
      readonly kind: "fits";
      readonly piece: PhotoPositionsPiece;
      /** The library that calculated it. */
      readonly library: string;
    }
  /** `why` is for the log, and has no text out of the file. */
  | { readonly kind: "unfit"; readonly why: string };

/** The calculation accepts that the way between neighbouring photos changes by
 *  5 cm and 0.35 degrees. All the same way, the 20 photos of the shortest
 *  usual piece add up to this; see the sidecar. */
const FURTHEST = { metres: 20 * 0.05, degrees: 20 * 0.35 } as const;

function degreesBetween(
  a: CameraPose["rotation"],
  b: CameraPose["rotation"],
): number {
  const dot = a.reduce((sum, v, i) => sum + v * (b[i] ?? 0), 0);
  const cos = Math.abs(dot) / (Math.hypot(...a) * Math.hypot(...b));
  return (2 * Math.acos(Math.min(1, cos)) * 180) / Math.PI;
}

function isNear(stored: CameraPose, { pose }: RecordedPhoto): boolean {
  const metres = Math.hypot(
    ...stored.position.map((v, i) => v - (pose.position[i] ?? 0)),
  );
  return (
    metres <= FURTHEST.metres &&
    degreesBetween(stored.rotation, pose.rotation) <= FURTHEST.degrees
  );
}

/**
 * The first piece in `text` that has exactly the photos of one of `wanted`,
 * each held out or not as there. `wanted` is tried in its order: the whole
 * piece, then the part of it that a card with little memory trains on. Never
 * throws.
 */
export function storedPiece(
  text: string,
  wanted: readonly (readonly RecordedPhoto[])[],
): StoredPiece {
  const unfit = (why: string): StoredPiece => ({ kind: "unfit", why });
  const read = readPhotoPositions(text);
  if (read.kind === "refused") return unfit(read.reason);
  if (read.kind === "other-format") return unfit("they have another format");
  const { calculation, library, pieces } = read.positions;
  if (calculation !== PHOTO_POSITIONS_CALCULATION) {
    return unfit("they are from another calculation");
  }
  for (const photos of wanted) {
    const recorded = new Map(photos.map((p) => [p.file, p]));
    // No file twice in a stored piece, so the same number is the same set.
    const piece = pieces.find(
      (p) =>
        p.photos.length === recorded.size &&
        p.photos.every((s) => recorded.get(s.file)?.heldOut === s.heldOut),
    );
    if (piece === undefined) continue;
    const near = piece.photos.every((s) => {
      const photo = recorded.get(s.file);
      return photo !== undefined && isNear(s, photo);
    });
    return near
      ? { kind: "fits", piece, library }
      : unfit("a photo lies too far from where it was recorded");
  }
  return unfit("they are of other photos");
}

/** The most pieces kept of one recording: a walk of 5 km, or fewer cut in more
 *  than one way. */
const MOST_PIECES = 60;

/**
 * The pieces of several such texts in one, each once: of two with the same
 * photos the first. What cannot be read, or is of another calculation than
 * today's, is left out; null when nothing is left. Throws a RangeError where
 * the whole is too large for such a file.
 */
export function joinPositions(
  texts: readonly (string | null)[],
): string | null {
  const files = texts.flatMap((text) => {
    const read = text === null ? null : readPhotoPositions(text);
    return read?.kind === "read" &&
      read.positions.calculation === PHOTO_POSITIONS_CALCULATION
      ? [read.positions]
      : [];
  });
  const [first] = files;
  if (first === undefined) return null;
  const pieces = new Map<string, PhotoPositionsPiece>();
  for (const piece of files.flatMap((f) => f.pieces)) {
    const photos = piece.photos
      .map((p) => `${p.file} ${String(p.heldOut)}`)
      .sort()
      .join("|");
    if (!pieces.has(photos)) pieces.set(photos, piece);
  }
  return writePhotoPositions({
    ...first,
    pieces: [...pieces.values()].slice(0, MOST_PIECES),
  });
}
