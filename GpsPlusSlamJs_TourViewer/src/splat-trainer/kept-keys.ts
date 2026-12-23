/**
 * Names of the files that keep a recording's finished stretches: the key a
 * stretch is known by, and the store keys of a job's record and of each
 * stretch's record, splat and picture. Pure but for the hash.
 *
 * @see kept-keys.ts.md
 */

import { sha256Hex } from "gps-plus-slam-app-framework/utils/sha256-hex";

import type { TrainerAdapter } from "./trainer-adapter.js";

/**
 * What a trained splat means. RAISE IT when a change moves or turns the
 * splats or changes what the PLY says: a pose fix in the recording's
 * reader, a new origin per stretch, another axis order. A stretch kept
 * before the change is then trained again instead of lying shifted beside
 * new ones. Leave it for a change of settings or quality only: the older
 * result still fits.
 */
export const RESULT_FORMAT = 1;

const STRETCH_KEY = /^[0-9a-f]{64}$/;
/** `<content key>/<stretch key>/<file>`. */
const STRETCH_FILE = /^[^/]+\/([0-9a-f]{64})\/(record|[^/]+\.(?:ply|jpg))$/;

/**
 * The key a stretch is known by: a hash of the photos it trains on, in
 * order, the kind of trainer and the result format. Never its position
 * along the walk, which another plan of the same walk gives to other photos.
 * Rejects where Web Crypto is missing (the recording's reader does too).
 */
export function stretchKeyOf(
  photoNames: readonly string[],
  trainer: TrainerAdapter["kind"],
  resultFormat: number = RESULT_FORMAT,
): Promise<string> {
  const text = JSON.stringify([resultFormat, trainer, photoNames]);
  return sha256Hex(new TextEncoder().encode(text));
}

export const isStretchKey = (key: string): boolean => STRETCH_KEY.test(key);

/** Whether a job can be kept under this content key. With a slash in it the
 *  file names would read back as another recording's. */
export const isContentKey = (key: string): boolean => /^[^/]+$/.test(key);

/** What every key of one recording's job starts with. */
export const jobPrefix = (contentKey: string): string => `${contentKey}/`;

export const jobRecordKey = (contentKey: string): string => `${contentKey}/job`;

/** The key of `file` (a splat, a picture or `record`) of one stretch. */
export const stretchFileKey = (
  contentKey: string,
  stretchKey: string,
  file: string,
): string => `${contentKey}/${stretchKey}/${file}`;

export const stretchRecordKey = (
  contentKey: string,
  stretchKey: string,
): string => stretchFileKey(contentKey, stretchKey, "record");

/** The recording a store key belongs to, or null when it names none. */
export function contentKeyOf(key: string): string | null {
  const slash = key.indexOf("/");
  return slash > 0 ? key.slice(0, slash) : null;
}

/** The stretch and file a key names, or null for any other key. */
export function parseStretchFile(
  key: string,
): { readonly stretchKey: string; readonly file: string } | null {
  const found = STRETCH_FILE.exec(key);
  const [, stretchKey, file] = found ?? [];
  return stretchKey === undefined || file === undefined
    ? null
    : { stretchKey, file };
}
