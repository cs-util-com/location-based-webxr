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
/** The version written. 0 was the same without the walked line. */
export const PACKAGE_VERSION = 1;

/** The verdicts a stretch can carry, best first. */
export const PACKAGE_VERDICTS = [
  "good",
  "weak",
  "poor",
] as const satisfies readonly Verdict[];

/** One place on the walked line, where a photo was taken. */
interface LinePoint {
  /** The walked metre, counted as a stretch's `fromM` and `toM` are. */
  readonly atM: number;
  /** Where the camera was, metres, in the frame of the splats. */
  readonly position: readonly [number, number, number];
  /** Where it looked: a direction of length 1 in the same frame. */
  readonly look: readonly [number, number, number];
}

/** The way the camera went, about a point per metre, in unbroken pieces of
 *  at least one point: a new piece starts where the tracking jumped. */
export type WalkedLine = readonly (readonly LinePoint[])[];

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
  /** Of the file, not of the page that reads it. */
  readonly version: 0 | typeof PACKAGE_VERSION;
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
  /** Of the whole walk, also where a stretch has no splat; null when the
   *  file has none. */
  readonly line: WalkedLine | null;
  readonly stretches: readonly PackageStretch[];
}

/** Where the package keeps the splat of stretch `number`. */
export const stretchPath = (number: number): string =>
  `stretches/${String(number).padStart(2, "0")}.ply`;

const isTriple = (v: unknown): boolean =>
  Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);

const isLinePoint = (v: unknown): boolean => {
  if (typeof v !== "object" || v === null) return false;
  const { atM, position, look } = v as Partial<
    Record<keyof LinePoint, unknown>
  >;
  return (
    Number.isFinite(atM) &&
    Number(atM) >= 0 &&
    isTriple(position) &&
    isTriple(look)
  );
};

/** Whether `value` is a line: every piece has a point, every number is
 *  finite. */
export const isWalkedLine = (value: unknown): value is WalkedLine =>
  Array.isArray(value) &&
  value.every(
    (piece) =>
      Array.isArray(piece) && piece.length > 0 && piece.every(isLinePoint),
  );
