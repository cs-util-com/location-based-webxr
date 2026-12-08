/**
 * Local-time date stamps on file names, with one formatter and two placements:
 *
 * - `suffix` (default): `<stem>-YYYY-MM-DD-HHMMSS<.zip?>`, for tour saves
 *   opened from a link or sample so reopening never suggests overwriting an
 *   edited file.
 * - `prefix`: `YYYY-MM-DD-HHMM-<name>`, for app output files such as perf logs
 *   that sort chronologically by name.
 *
 * @see dated-file-name.ts.md
 */

/** Where the local date stamp is placed relative to the file name. */
export type DatePlacement = 'suffix' | 'prefix';

/** Local wall-clock stamp: `YYYY-MM-DD-HHMM` or `YYYY-MM-DD-HHMMSS`. */
function formatLocalDateStamp(now: Date, withSeconds: boolean): string {
  const two = (n: number): string => String(n).padStart(2, '0');
  const day = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
  const time = `${two(now.getHours())}${two(now.getMinutes())}${withSeconds ? two(now.getSeconds()) : ''}`;
  return `${day}-${time}`;
}

/** `name` with `insert` before its `.zip` ending (any case), else at its
 *  end: a ".zip" that is not the end is part of the name. */
function beforeZip(name: string, insert: string): string {
  const at = /\.zip$/i.test(name) ? name.length - 4 : name.length;
  return `${name.slice(0, at)}${insert}${name.slice(at)}`;
}

/**
 * Stamp `name` with the local date and time of `now`.
 *
 * - `'suffix'` (default): inserts `-YYYY-MM-DD-HHMMSS` before a trailing
 *   `.zip` (any case) or at the end of `name`.
 * - `'prefix'`: prepends `YYYY-MM-DD-HHMM-` to `name`.
 */
export function datedFileName(
  name: string,
  now: Date,
  placement: DatePlacement = 'suffix'
): string {
  if (placement === 'prefix') {
    return `${formatLocalDateStamp(now, false)}-${name}`;
  }
  return beforeZip(name, `-${formatLocalDateStamp(now, true)}`);
}

/** The stamp `datedFileName` (suffix placement) puts before a name's `.zip`
 *  (or at its end), and the ` (1)` a browser adds to a download whose name
 *  was taken. */
const DATE_STAMP = /-\d{4}-\d{2}-\d{2}-\d{6}(?: \(\d+\))?(\.zip)?$/i;

/**
 * The inverse of `datedFileName` (suffix placement): `name` without its
 * `-YYYY-MM-DD-HHMMSS` stamp (and a browser's ` (1)` after it) before the
 * `.zip` (any case) or at its end; any other name as it is.
 */
export function undatedFileName(name: string): string {
  return name.replace(DATE_STAMP, (_stamp, zip?: string) => zip ?? '');
}
