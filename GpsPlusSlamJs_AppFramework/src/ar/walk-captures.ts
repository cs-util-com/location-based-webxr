/**
 * Which photos of a recording a walk is planned with, and in which order: one
 * rule for every app, because the pieces of a walk (`walk-windows.ts`) and its
 * held-out photos follow from this list. Reads the recorded actions and the
 * names of the zip's entries, never a photo.
 *
 * @see walk-captures.ts.md
 */

import type { Quaternion, Vector3 } from 'gps-plus-slam-js';

import { isFiniteTuple, isRecord } from '../utils/json-guards.js';

/** The recorder's photo action. */
export const CAPTURE_ACTION = 'gpsData/add2dImage';

/** A recorded action, as far as this module trusts it. */
export interface RecordedAction {
  readonly type: string;
  readonly payload?: unknown;
}

/**
 * From which share of the photos one size counts as the recording's: the
 * photos of any other size, or without a recorded one, are then left out,
 * since one lens fits one size only. A starting value, not measured: about
 * one in 160 of the recordings looked at mixes sizes, and how large the
 * odd share is there is unknown. What another value would change: 0.6
 * would also read a walk that loses up to four photos in ten; 0.95 would
 * refuse a walk of 100 photos for six odd ones, even scattered ones that
 * leave no gap.
 */
export const DOMINANT_SIZE_SHARE = 0.8;

/** One camera capture whose photo the zip carries. */
export interface WalkCapture {
  /** The photo's archive entry name (under the recording's folder). */
  readonly entry: string;
  /** Camera position, raw WebXR (metres, the recording's AR origin). */
  readonly position: Vector3;
  /** Camera rotation, raw WebXR `[x, y, z, w]`. */
  readonly rotation: Quaternion;
  /** The screen rotation the capture recorded (degrees). */
  readonly screenRotation: number;
  /** Epoch milliseconds, or null when the capture carries no time. */
  readonly capturedAt: number | null;
}

/** The photos of a walk, or a sentence that says why there are none. */
export type WalkCaptures =
  | {
      readonly kind: 'selected';
      /** One per kept photo, in walk order. */
      readonly captures: readonly WalkCapture[];
      /** The size all of them have. */
      readonly frame: FrameSize;
      /** Captures without a photo in the zip. */
      readonly skipped: number;
      /** Captures left out for another size than `frame`, or none. */
      readonly otherSize: number;
    }
  | { readonly kind: 'refused'; readonly reason: string };

/** A refusal carried out of the steps; caught in `selectWalkCaptures`. */
class Refusal extends Error {}

/**
 * The captures of `actions` to plan the walk with. `folder` is where the
 * recording lies in the zip (empty, or with its trailing slash) and `present`
 * holds the zip's entry names. Refuses, never throws, a recording without a
 * usable photo, one with a broken pose or an action that is no object, and one
 * whose photos share no size.
 */
export function selectWalkCaptures(
  actions: readonly RecordedAction[],
  folder: string,
  present: ReadonlySet<string>
): WalkCaptures {
  try {
    const { found, skipped } = capturesOf(actions, folder, present);
    if (found.length === 0) {
      throw new Refusal(
        skipped > 0
          ? "None of the recording's camera captures has its photo in the zip."
          : 'The recording has no camera captures.'
      );
    }
    const frame = frameSizeOf(found);
    const captures = inWalkOrder(
      found.filter((f) => isSize(f, frame)).map((f) => f.capture)
    );
    return {
      kind: 'selected',
      captures,
      frame,
      skipped,
      otherSize: found.length - captures.length,
    };
  } catch (err) {
    if (err instanceof Refusal) return { kind: 'refused', reason: err.message };
    throw err;
  }
}

interface CapturePayload {
  readonly imageFile: string;
  readonly position: Vector3;
  readonly rotation: Quaternion;
  readonly screenRotation: number;
  readonly capturedAt: number | null;
  readonly width: unknown;
  readonly height: unknown;
}

/** The file a capture action names, or null when it names none. */
function captureFileOf(action: RecordedAction): string | null {
  const p = action.payload as Record<string, unknown> | null | undefined;
  if (typeof p !== 'object' || p === null) return null;
  return typeof p.imageFile === 'string' && p.imageFile !== ''
    ? p.imageFile
    : null;
}

/** A capture action's payload, for a capture whose photo the zip
 *  carries; one without a valid pose is refused, never guessed. */
function capturePayloadOf(
  action: RecordedAction,
  imageFile: string
): CapturePayload {
  const p = action.payload as Record<string, unknown>;
  if (
    !isFiniteTuple<Vector3>(p.position, 3) ||
    !isFiniteTuple<Quaternion>(p.rotation, 4)
  ) {
    throw new Refusal(`The camera capture ${imageFile} carries no valid pose.`);
  }
  return {
    imageFile,
    position: [...p.position],
    rotation: [...p.rotation],
    screenRotation:
      typeof p.screenRotation === 'number' && Number.isFinite(p.screenRotation)
        ? p.screenRotation
        : 0,
    capturedAt:
      typeof p.capturedAt === 'number' && Number.isFinite(p.capturedAt)
        ? p.capturedAt
        : null,
    width: p.width,
    height: p.height,
  };
}

/** A capture with the photo size it recorded, as read (untrusted). */
interface SizedCapture {
  readonly capture: WalkCapture;
  readonly width: unknown;
  readonly height: unknown;
}

interface FrameSize {
  readonly width: number;
  readonly height: number;
}

const isSize = (c: SizedCapture, size: FrameSize): boolean =>
  c.width === size.width && c.height === size.height;

/**
 * The captures whose photo the zip carries, one per file: a file captured
 * again keeps its last pose and size, as the zip keeps its last write. A
 * capture naming no file, or one the zip lacks, is skipped and counted
 * before its pose is looked at (it is never trained on). In recorded
 * order, each with the size its photo is recorded to have.
 */
function capturesOf(
  actions: readonly RecordedAction[],
  folder: string,
  present: ReadonlySet<string>
): { found: SizedCapture[]; skipped: number } {
  const byEntry = new Map<string, SizedCapture>();
  let skipped = 0;
  for (const action of actions) {
    if (!isRecord(action)) {
      throw new Refusal('The recording holds an action that cannot be read.');
    }
    if (action.type !== CAPTURE_ACTION) continue;
    const imageFile = captureFileOf(action);
    const entry = imageFile === null ? null : `${folder}${imageFile}`;
    if (imageFile === null || entry === null || !present.has(entry)) {
      skipped += 1;
      continue;
    }
    const p = capturePayloadOf(action, imageFile);
    // Delete first so a re-capture takes its new place in recorded order.
    byEntry.delete(entry);
    byEntry.set(entry, {
      capture: {
        entry,
        position: p.position,
        rotation: p.rotation,
        screenRotation: p.screenRotation,
        capturedAt: p.capturedAt,
      },
      width: p.width,
      height: p.height,
    });
  }
  return { found: [...byEntry.values()], skipped };
}

/** `captures` by capture time when every one carries it (the recorder may
 *  dispatch them out of order); otherwise in recorded order. */
function inWalkOrder(captures: readonly WalkCapture[]): WalkCapture[] {
  const ordered = [...captures];
  if (ordered.every((c) => c.capturedAt !== null)) {
    // Array.prototype.sort is stable, so equal times keep recorded order.
    ordered.sort((a, b) => (a.capturedAt ?? 0) - (b.capturedAt ?? 0));
  }
  return ordered;
}

/** The photo size at least `DOMINANT_SIZE_SHARE` of `found` recorded;
 *  refused when there is none, for one lens fits one size only. Photos
 *  without a recorded size count against it. */
function frameSizeOf(found: readonly SizedCapture[]): FrameSize {
  const counts = new Map<string, { size: FrameSize; count: number }>();
  for (const { width, height } of found) {
    if (!isPositiveInteger(width) || !isPositiveInteger(height)) continue;
    const key = `${width}x${height}`;
    const seen = counts.get(key) ?? { size: { width, height }, count: 0 };
    seen.count += 1;
    counts.set(key, seen);
  }
  for (const { size, count } of counts.values()) {
    if (count / found.length >= DOMINANT_SIZE_SHARE) return size;
  }
  throw new Refusal(
    counts.size > 1
      ? "The recording's photos are not all the same size."
      : 'The recording does not say how large its photos are, so the lens cannot be fitted to them.'
  );
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}
