/**
 * The checks a record is read back with, and the judgement of one, which
 * decides whether it may be used, replaced or must be left alone. Pure.
 *
 * @see kept-records.ts.md
 */

export type Json = Readonly<Record<string, unknown>>;

/** How each version's record is read into today's; null when a field that
 *  version needs is missing or wrong. */
export type Readers<T> = Readonly<Record<number, (raw: Json) => T | null>>;

export type Judged<T> =
  | { readonly kind: "ok"; readonly record: T }
  | { readonly kind: "damaged" }
  /** Written by a newer page: not to be used, replaced or deleted. */
  | { readonly kind: "newer" }
  /** Of an older version nobody left a reader for: not to be replaced. */
  | { readonly kind: "older" };

const isObject = (v: unknown): v is Json =>
  typeof v === "object" && v !== null && !Array.isArray(v);
// The checks a record is read with; the live page's own record uses them too.
export const isNumber = (v: unknown): v is number => Number.isFinite(v);
const isVersion = (v: unknown): v is number =>
  isNumber(v) && Number.isInteger(v) && v >= 0;
export const isPositive = (v: unknown): boolean => isNumber(v) && v > 0;
export const isText = (v: unknown): v is string => typeof v === "string";
export const isFlag = (v: unknown): boolean => typeof v === "boolean";
export const oneOf =
  (...values: readonly unknown[]) =>
  (v: unknown): boolean =>
    values.includes(v);
export const orNull =
  (check: (v: unknown) => boolean) =>
  (v: unknown): boolean =>
    v === null || check(v);
export const listOf =
  (check: (v: unknown) => boolean) =>
  (v: unknown): boolean =>
    Array.isArray(v) && v.every(check);
export const fileOf =
  (ending: string) =>
  (v: unknown): boolean =>
    isText(v) && v.endsWith(ending) && !v.includes("/");

type Checks<T> = { readonly [K in keyof Required<T>]: (v: unknown) => boolean };
/** Whether an object's fields pass; naming every field of `T` is the
 *  compiler's to demand, so a new field cannot be forgotten here. */
export const shaped =
  <T>(checks: Checks<T>) =>
  (v: unknown): boolean =>
    isObject(v) &&
    Object.entries<(field: unknown) => boolean>(checks).every(([name, check]) =>
      check(v[name]),
    );

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/**
 * What a record read back is. The order matters: not JSON, or a version that
 * is no whole number of 0 or more, is damaged; then a version above `own` is
 * newer, whatever else the record holds; only then are the fields asked, by
 * the rules of the record's own version.
 */
export function judgeRecord<T>(
  text: string,
  readers: Readers<T>,
  own: number,
): Judged<T> {
  const raw = parse(text);
  const version = isObject(raw) ? raw["version"] : undefined;
  if (!isObject(raw) || !isVersion(version)) return { kind: "damaged" };
  if (version > own) return { kind: "newer" };
  const read = readers[version];
  if (read === undefined) return { kind: "older" };
  const record = read(raw);
  return record === null ? { kind: "damaged" } : { kind: "ok", record };
}
