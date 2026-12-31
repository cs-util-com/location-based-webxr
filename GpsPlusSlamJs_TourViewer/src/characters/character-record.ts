/**
 * The character record (`character.json`): what the library keeps next to
 * a character's pictures, and what an exchange file carries inside its
 * PNG. Pure validation, no storage.
 */

import { isJsonObject as isObject } from "gps-plus-slam-app-framework/utils/json-guards";

import { versionedIn } from "../theater/kept-skeleton.js";
import type { Skeleton } from "../theater/skeleton.js";

export const CHARACTER_FORMAT = 1;
const NAME_MAX = 40;
export const DEFAULT_TOOL = "character maker";

/** The drawings of a sheet in its order: the upper row, the lower one, and the
 *  eight of a sheet of 4 x 4 below them. */
export const POSE_NAMES = [
  ...(["resting", "talking", "talking wide", "pointing"] as const),
  ...(["back", "step", "raised", "hurt"] as const),
  ...(["strike", "cast", "guard", "kneeling", "sitting"] as const),
  "defeated on the back",
  "defeated on the side",
  "defeated face down",
] as const;

/** The drawings of the lower row, in the order of its picture: back, step,
 *  raised, hurt. For each how large its figure is there against the first
 *  pose (`BottomRow` of `sheet-align.ts`), or `null` for one that was left
 *  out. */
export type BottomSizes = readonly (number | null)[];

/** The same for the eight drawings below: strike to defeated. Each is a picture
 *  of its own, and its size says how large it is there against half the scale
 *  of the first pose (`alignFrames` of `sheet-align.ts`). */
export type ActionSizes = readonly (number | null)[];

export interface CharacterRecord {
  readonly format: number;
  readonly libraryId: string;
  readonly name: string;
  /** True when the name was given automatically ("Guide N"). */
  readonly autoName: boolean;
  readonly createdAtIso: string;
  /** True for "steady body" (aligned frames), false for "as drawn". */
  readonly steady: boolean;
  readonly describedAs: string;
  readonly tool: string;
  /** There is a lower row, in a picture of its own. */
  readonly bottomRow?: BottomSizes;
  /** There are drawings below the lower row, in pictures of their own. */
  readonly actions?: ActionSizes;
  /** Drawings that a person left out and can take in again, for their pictures
   *  are still there: the size that each had in `bottomRow` (0 to 3) or in
   *  `actions` (4 to 11), where it is `null` now. */
  readonly leftOut?: readonly (number | null)[];
}

export type ImportedRecord =
  | {
      readonly kind: "ok";
      readonly name: string;
      readonly steady: boolean;
      readonly describedAs: string;
      readonly bottomRow?: BottomSizes;
      readonly actions?: ActionSizes;
      /** A library's own record never has it: there it is kept elsewhere. */
      readonly skeleton?: Skeleton;
    }
  | { readonly kind: "newer" }
  | { readonly kind: "unreadable" };

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
const LIBRARY_ID = /^c[0-9a-z]+$/;

/** No drawing is smaller than this in its cell: a weapon that reaches three
 *  times the figure's height to one side gives 0.1, one above the head never
 *  so little. */
export const SMALLEST_SIZE = 0.1;

export const isBottomSize = (v: unknown): v is number =>
  typeof v === "number" && v >= SMALLEST_SIZE && v <= 1;

/** The `count` sizes in `v`, or `undefined`: a list that does not read, or in
 *  which nobody is, is none. The upper row is a character without it. */
function sizesOf(v: unknown, count: number): (number | null)[] | undefined {
  if (!Array.isArray(v) || v.length !== count) return undefined;
  const sizes = v.map((n) => (isBottomSize(n) ? n : null));
  const isWhole = sizes.every((n, i) => n === v[i]);
  return isWhole && sizes.some((n) => n !== null) ? sizes : undefined;
}

/** The lower row that `v` describes (`sizesOf`). */
export const bottomSizesOf = (v: unknown): BottomSizes | undefined =>
  sizesOf(v, 4);

/** What a record says of the drawings below the upper row, those that were left
 *  out included. */
function lowerIn(v: Readonly<Record<string, unknown>>) {
  const bottomRow = bottomSizesOf(v.bottomRow);
  const actions: ActionSizes | undefined = sizesOf(v.actions, 8);
  const leftOut = sizesOf(v.leftOut, 12);
  return {
    ...(bottomRow && { bottomRow }),
    ...(actions && { actions }),
    ...(leftOut && { leftOut }),
  };
}

/** How many drawings of a sheet cannot be left out: a character is its upper
 *  row. */
export const ALWAYS_IN = 4;

/** Which drawings of `POSE_NAMES` a person left out and can take in again. */
export const leftOutOf = ({
  leftOut = [],
}: Pick<CharacterRecord, "leftOut">): number[] =>
  leftOut.flatMap((size, i) => (size === null ? [] : [ALWAYS_IN + i]));

/** The record with drawing `index` of `POSE_NAMES` left out, or taken in
 *  again; as it was where that changes nothing. Throws for a drawing that it
 *  does not have. A row of which nothing is left is no row. */
export function withDrawing(
  record: CharacterRecord,
  index: number,
  isOut: boolean,
): CharacterRecord {
  const { bottomRow, actions, leftOut, ...others } = record;
  const none = (count: number): null[] => Array<null>(count).fill(null);
  const taken = [...(bottomRow ?? none(4)), ...(actions ?? none(8))];
  const out = [...(leftOut ?? none(12))];
  const i = index - ALWAYS_IN;
  const [from, to] = isOut ? [taken, out] : [out, taken];
  const size = from[i] ?? null;
  if (size === null) {
    if ((to[i] ?? null) !== null) return record;
    throw new Error("This character does not have that drawing.");
  }
  to[i] = size;
  from[i] = null;
  const lower = {
    bottomRow: taken.slice(0, 4),
    actions: taken.slice(4),
    leftOut: out,
  };
  return { ...others, ...lowerIn(lower) };
}

/** A full library record, or null when any field is missing or wrong. */
export function recordOf(v: unknown): CharacterRecord | null {
  if (!isObject(v) || v.format !== CHARACTER_FORMAT) return null;
  const { libraryId, name, autoName, createdAtIso } = v;
  const { steady, describedAs, tool } = v;
  if (typeof libraryId !== "string" || !LIBRARY_ID.test(libraryId)) {
    return null;
  }
  if (typeof name !== "string" || nameProblem(name) !== null) return null;
  if (typeof createdAtIso !== "string" || !ISO.test(createdAtIso)) return null;
  if (Number.isNaN(Date.parse(createdAtIso))) return null;
  if (typeof autoName !== "boolean" || typeof steady !== "boolean") return null;
  if (typeof describedAs !== "string" || typeof tool !== "string") return null;
  return {
    format: CHARACTER_FORMAT,
    libraryId,
    name,
    autoName,
    createdAtIso,
    steady,
    describedAs,
    tool,
    ...lowerIn(v),
  };
}

/** Why a name cannot be stored, in the words the field shows, or null. */
export function nameProblem(name: string): string | null {
  const letters = [...name.trim()];
  if (letters.length === 0) return "A name needs at least one letter.";
  if (letters.length > NAME_MAX) {
    return `A name can have up to ${NAME_MAX} letters.`;
  }
  return null;
}

/** The name trimmed and cut to the cap (by letters, not UTF-16 units). */
export function cappedName(name: string): string {
  return [...name.trim()].slice(0, NAME_MAX).join("").trim();
}

/** The first "Guide N" not in the list. */
export function nextGuideName(names: readonly string[]): string {
  const taken = new Set(names);
  let n = 1;
  while (taken.has(`Guide ${n}`)) n++;
  return `Guide ${n}`;
}

/** A folder-safe id: "c", the time and a random tail, base 36. */
export function newLibraryId(now: number, random: () => number): string {
  const tail = Math.floor(random() * 36 ** 6)
    .toString(36)
    .padStart(6, "0");
  return `c${Math.max(0, Math.floor(now)).toString(36)}${tail}`;
}

/** The time (ms) a library id was made at (`newLibraryId`), or null for
 *  an id that holds none. */
export function libraryIdTime(id: string): number | null {
  const m = /^c([0-9a-z]+)[0-9a-z]{6}$/.exec(id);
  if (m === null) return null;
  const t = parseInt(m[1] ?? "", 36);
  return Number.isSafeInteger(t) ? t : null;
}

/**
 * The fields an exchange file may bring: only known ones, of the right
 * type. A missing format reads as unreadable, a higher one as newer.
 */
export function importedRecordOf(v: unknown): ImportedRecord {
  if (!isObject(v) || typeof v.format !== "number") {
    return { kind: "unreadable" };
  }
  if (v.format > CHARACTER_FORMAT) return { kind: "newer" };
  if (v.format !== CHARACTER_FORMAT) return { kind: "unreadable" };
  const skeleton = versionedIn(v.skeleton);
  // What was left out is not in a file.
  const { leftOut: _none, ...lower } = lowerIn(v);
  return {
    kind: "ok",
    ...lower,
    ...(skeleton && { skeleton }),
    name: typeof v.name === "string" ? cappedName(v.name) : "",
    steady: v.steady === true,
    describedAs: typeof v.describedAs === "string" ? v.describedAs : "",
  };
}
