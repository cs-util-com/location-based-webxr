# `dated-file-name.ts`

## Purpose

Local-time date stamping for downloaded or shared file names. One formatter backs two placements:

- `suffix` (default): inserts `-YYYY-MM-DD-HHMMSS` before a trailing `.zip` (any case) or at the end, used when saving a tour opened from a link or sample so reopening never suggests overwriting an edited file.
- `prefix`: prepends `YYYY-MM-DD-HHMM-` to the file name, used for app output files such as perf logs so downloads sort chronologically.

## Public API

- `type DatePlacement = 'suffix' | 'prefix'`
- `datedFileName(name: string, now: Date, placement?: DatePlacement): string`
  - `placement` defaults to `'suffix'`.
  - Uses local wall-clock time (`getFullYear`, `getMonth`, `getDate`, `getHours`, `getMinutes`, and `getSeconds` for `'suffix'`).
- `undatedFileName(name: string): string`
  - Inverse of suffix `datedFileName`: strips a trailing `-YYYY-MM-DD-HHMMSS` stamp (and an optional browser duplicate suffix such as ` (1)`) before `.zip` (any case) or at the end; leaves all other names unchanged. A stamp the user typed is stripped too, which is acceptable because Tour Viewer's Done screen offers the result only as a guess ("or whatever the file at your link is called").

## Invariants & assumptions

- Local wall clock is intentional: users read downloaded filenames in their own time zone. Two opens in the same local second (or in a repeated daylight-saving hour) share a suffix stamp.
- Only a trailing `.zip` (case-insensitive) is preserved after the suffix stamp; `.zip` earlier in the name (such as `a.zip.bak`) is treated as part of the stem.
- Prefix placement never modifies `name`; it always prepends exactly 16 characters (`YYYY-MM-DD-HHMM-`). Because prefix stamps have minute granularity, callers that need sub-minute uniqueness include a short unique id in `name` (as OsmDemo does for perf logs).

## Examples

```ts
datedFileName('tour-abc.zip', new Date(2026, 9, 7, 9, 5, 59));
// -> 'tour-abc-2026-10-07-090559.zip'

datedFileName(
  'osmdemo-perf-log-1234.json',
  new Date(2026, 11, 8, 7, 31, 45),
  'prefix'
);
// -> '2026-12-08-0731-osmdemo-perf-log-1234.json'

undatedFileName('castle-2026-10-07-090500 (1).zip');
// -> 'castle.zip'
```

## Tests

- `dated-file-name.test.ts`: suffix placement (`.zip`, `.ZIP`, non-`.zip` endings, midnight/year-end padding), prefix placement, and `undatedFileName` (stamps, browser duplicate suffixes, non-matching names).
- `dated-file-name.property.test.ts`: distinct local seconds produce distinct suffix names; distinct local minutes produce distinct prefix names ("differs for any two local minutes (prefix)"); suffix keeps stem and `.zip` ending; prefix always prepends `YYYY-MM-DD-HHMM-` and preserves the full name; `undatedFileName` is the inverse of suffix `datedFileName` and leaves unstamped names unchanged.
