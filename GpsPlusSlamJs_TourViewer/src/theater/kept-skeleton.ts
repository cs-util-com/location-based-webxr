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

/** A skeleton as text, as it is kept and as a person can copy it. */
export const skeletonText = (skeleton: Skeleton): string =>
  JSON.stringify({ version: VERSION, ...skeleton });

/** The skeleton in `text`; `null` when it is broken, of another version, or
 *  has anything missing. */
export function readSkeleton(text: string): Skeleton | null {
  try {
    const value: unknown = JSON.parse(text);
    return isJsonObject(value) && value["version"] === VERSION
      ? skeletonIn(value)
      : null;
  } catch {
    return null;
  }
}

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** The one kept for a figure, `null` without a good one. */
export function keptSkeleton(
  figure: string,
  storage: Store | null = pageStorage(),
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
  storage: Store | null = pageStorage(),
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
