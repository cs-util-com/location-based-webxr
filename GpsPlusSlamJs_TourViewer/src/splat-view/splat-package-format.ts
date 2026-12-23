/**
 * The splat package's format: the names, the version and the types of the
 * zip the splat trainer page saves and a viewer opens. The writer
 * (`splat-trainer/save-package.ts`) and the reader
 * (`read-splat-package.ts`) both take them from here, so the two cannot
 * drift apart.
 *
 * @see splat-package-format.ts.md
 */

import type { Verdict } from "../splat-trainer/trainer-adapter.js";

export const PACKAGE_MANIFEST = "splat-package.json";
export const PACKAGE_FORMAT = "splat-package";
/** 0 while the format is provisional: practice files and GPU-trained
 *  files alike, until the format is settled and given its first number. */
export const PACKAGE_VERSION = 0;

/** The verdicts a stretch can carry, best first. */
export const PACKAGE_VERDICTS = [
  "good",
  "weak",
  "poor",
] as const satisfies readonly Verdict[];

/** One stretch of the walk, as the manifest lists it. */
export interface PackageStretch {
  /** The stretch's number as people count it, from 1. */
  readonly number: number;
  /** Where along the walk it starts and ends, metres. */
  readonly fromM: number;
  readonly toM: number;
  readonly photos: number;
  /** 1 for the first try; each "train again" added one. */
  readonly attempts: number;
  readonly verdict: Verdict | null;
  /** True for anything not judged good. */
  readonly marked: boolean;
  readonly reasons: readonly string[];
  readonly atCameraDb: number | null;
  readonly heldOutDb: number | null;
  /** The stretch's PLY in the zip, or null when it has none. */
  readonly splat: string | null;
}

export interface PackageManifest {
  readonly format: typeof PACKAGE_FORMAT;
  readonly version: typeof PACKAGE_VERSION;
  readonly trainer: "practice" | "gpu";
  /** True for a practice file, which holds no splat. */
  readonly placeholder: boolean;
  readonly note?: string;
  readonly walk: {
    readonly photos: number;
    readonly lengthM: number;
    readonly photoWidth: number;
    readonly photoHeight: number;
  } | null;
  readonly stretches: readonly PackageStretch[];
}

/** Where the package keeps the splat of stretch `number`. */
export const stretchPath = (number: number): string =>
  `stretches/${String(number).padStart(2, "0")}.ply`;

/** Whether `path` has the shape {@link stretchPath} writes. */
export const isStretchPath = (path: string): boolean =>
  /^stretches\/[0-9]+\.ply$/.test(path);
