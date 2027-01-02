/**
 * The splat package's format: the names, the version and the types of the
 * zip the splat page saves and opens. The writer
 * (`splat-trainer/save-package.ts`) and the reader
 * (`read-splat-package.ts`) both take them from here, so the two cannot
 * drift apart.
 *
 * @see splat-package-format.ts.md
 */

import type {
  TrainedPositions,
  Verdict,
  VersionName,
} from "../splat-trainer/trainer-adapter.js";
import type { SplatMeasurement } from "./package-measurements.js";

export const PACKAGE_MANIFEST = "splat-package.json";
export const PACKAGE_FORMAT = "splat-package";
/** The kinds of file a splat can have in the zip, by their endings. */
export type SplatFileKind = "ply" | "spz";
/** The version written, by the kind of its splats. 0 was 1 without the walked
 *  line. A page that knows no SPZ says of a 2 that it is too new for it; of a
 *  1 with an SPZ in it, it would say that it is damaged. */
export const PACKAGE_VERSIONS = {
  ply: 1,
  spz: 2,
} as const satisfies Record<SplatFileKind, number>;
/** The newest one read. */
export const NEWEST_PACKAGE_VERSION = PACKAGE_VERSIONS.spz;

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
  /** Training details of the splat, when known. */
  readonly version?: VersionName;
  readonly positions?: TrainedPositions;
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
  /** The stretch's splat file in the zip, or null when it has none. */
  readonly splat: string | null;
  /** The lines and areas measured here, in the frame of the splat; absent
   *  without any. A page that does not know them passes over them, so they
   *  raise no version. */
  readonly measurements?: readonly SplatMeasurement[];
}

export interface PackageManifest {
  readonly format: typeof PACKAGE_FORMAT;
  /** Of the file, not of the page that reads it. */
  readonly version: 0 | (typeof PACKAGE_VERSIONS)[SplatFileKind];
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
export const stretchPath = (
  number: number,
  kind: SplatFileKind = "ply",
): string => `stretches/${String(number).padStart(2, "0")}.${kind}`;

/**
 * The listed stretch that a point of the line at `atM` belongs to, or
 * undefined where the file has none. At the metre where one ends and the
 * next one starts it is the next one, and where several start, as when
 * somebody stood still, the one that goes on the furthest.
 */
export function stretchAt<T extends Pick<PackageStretch, "fromM" | "toM">>(
  atM: number,
  stretches: readonly T[],
): T | undefined {
  return stretches
    .filter(({ fromM, toM }) => fromM <= atM && atM <= toM)
    .reduce<T | undefined>(
      (best, s) =>
        best === undefined ||
        s.fromM > best.fromM ||
        (s.fromM === best.fromM && s.toM > best.toM)
          ? s
          : best,
      undefined,
    );
}

/** The lengths a `look` may have: the writer rounds it to a hundredth, and
 *  another writer may round it more. */
const LOOK_LENGTH = { min: 0.9, max: 1.1 };

const isTriple = (v: unknown): v is readonly number[] =>
  Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);

const isLinePoint = (v: unknown): v is LinePoint => {
  if (typeof v !== "object" || v === null) return false;
  const { atM, position, look } = v as Partial<
    Record<keyof LinePoint, unknown>
  >;
  return (
    Number.isFinite(atM) &&
    Number(atM) >= 0 &&
    isTriple(position) &&
    isTriple(look) &&
    Math.hypot(...look) >= LOOK_LENGTH.min &&
    Math.hypot(...look) <= LOOK_LENGTH.max
  );
};

const isPiece = (v: unknown): boolean =>
  Array.isArray(v) &&
  v.length > 0 &&
  v.every(isLinePoint) &&
  v.every((p, i) => p.atM >= (v[i - 1]?.atM ?? 0));

/** Whether `value` is a line: every piece has a point, every number is
 *  finite, every `look` a direction, and no piece runs backwards. */
export const isWalkedLine = (value: unknown): value is WalkedLine =>
  Array.isArray(value) && value.every(isPiece);
