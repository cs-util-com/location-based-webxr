# sort-file.ts

## Purpose

One button opens both kinds of zip: this tells them apart.

## Public API

- `sortFile(file) -> "recording" | "saved" | BadFile`. Never rejects.
- `BadFile`: `neither` (no zip, or a zip of something else), `damaged` (a zip cut off before
  its end), `unreadable` (moved or changed since it was chosen), `too-large` (its list alone
  is past the caps).

## Invariants & assumptions

- Only the zip's list of entries is read, under a recording's caps: an hour's walk has more
  entries than any saved splat.
- A zip with `splat-package.json` is a saved splat, whatever else is in it. One with action
  entries is a recording. Whether it is a good one, its own reader judges.

## Example

`if ((await sortFile(file)) === "saved") openSaved(file);`

## Tests

`sort-file.test.ts`.
