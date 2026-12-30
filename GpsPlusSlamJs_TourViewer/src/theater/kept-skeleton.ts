/**
 * The skeletons that this device keeps, one for each figure. The only place
 * that knows where and how they are written.
 *
 * Sidecar: `kept-skeleton.ts.md`.
 */

import { isJsonObject } from "gps-plus-slam-app-framework/utils/json-guards";
import { pageStorage } from "../page-storage";
import { skeletonIn, type Skeleton } from "./skeleton";

/** Raised when an old text no longer means the same. */
const VERSION = 2;
const keyOf = (figure: string): string => `theater-skeleton.${figure}`;

/** The name here of a character of the library. */
export const savedFigure = (libraryId: string): string => `saved:${libraryId}`;

/** A skeleton with its version, as it is written wherever it is kept. */
export const versioned = (skeleton: Skeleton): object => ({
  version: VERSION,
  ...skeleton,
});

/** The one in what `versioned` made and somebody may have changed; `null` when
 *  it is broken, of another version, or has anything missing. */
export const versionedIn = (value: unknown): Skeleton | null =>
  isJsonObject(value) && value["version"] === VERSION
    ? skeletonIn(value)
    : null;

/** A skeleton as text, as it is kept and as a person can copy it. */
export const skeletonText = (skeleton: Skeleton): string =>
  JSON.stringify(versioned(skeleton));

/** The skeleton in `text`, by the rules of `versionedIn`. */
export function readSkeleton(text: string): Skeleton | null {
  try {
    return versionedIn(JSON.parse(text));
  } catch {
    return null;
  }
}

/** The part of the browser's storage that is needed. */
export type SkeletonStorage = Pick<
  Storage,
  "getItem" | "setItem" | "removeItem"
>;

/** The one kept for a figure, `null` without a good one. */
export function keptSkeleton(
  figure: string,
  storage: SkeletonStorage | null = pageStorage(),
): Skeleton | null {
  try {
    const text = storage?.getItem(keyOf(figure)) ?? null;
    return text === null ? null : readSkeleton(text);
  } catch {
    return null;
  }
}

/** Keeps it, or forgets it with `null`. Says whether this browser did. */
export function keepSkeleton(
  figure: string,
  skeleton: Skeleton | null,
  storage: SkeletonStorage | null = pageStorage(),
): boolean {
  if (storage === null) return false;
  try {
    if (skeleton === null) storage.removeItem(keyOf(figure));
    else storage.setItem(keyOf(figure), skeletonText(skeleton));
    return true;
  } catch {
    // The storage is full.
    return false;
  }
}
