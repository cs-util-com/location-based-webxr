# ar-sheet-size.ts

## Purpose

How high the AR editing sheet (`ar-sheet.ts`) stands. The creator holds the
phone up at the scene while editing, so a part of it always stays in view.

## Public API

- `SHEET_SHARE` - 0.66, the share of the visible height it opens at.
- `SHEET_LIMITS` - `{ min: 0.3, max: 0.7, dismiss: 0.2 }`: where a drag
  leaves it, and under what it goes.
- `sheetRelease(share)` - where a sheet let go at `share` rests, a number
  from `min` to `max`; null when it goes: under `dismiss`, and for NaN (no
  height to take a share of).

## Invariants & assumptions

- A share is of the height that is visible: with the keyboard up, of what
  is left over it. At least 30 % of that is scene.
- The sheet is as wide as the screen at every width. The editor's own rule
  about window widths is not asked: AR runs on a phone only.

## Examples

```ts
sheetRelease(0.5); // 0.5
sheetRelease(0.9); // 0.7
sheetRelease(0.1); // null: close it
```

## Tests

`ar-sheet-size.test.ts`: the numbers, the limits, a dismissal, and as a
property that every release rests within the limits or goes.
