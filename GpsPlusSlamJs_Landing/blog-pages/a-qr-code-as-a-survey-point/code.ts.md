# `code.ts`

**Purpose:** the QR code of the page. It is real and opens the tour maker.

## Public API

- `CODE_LINK`: what it says.
- `QR`: its modules, `#` is dark. Version 2, error correction level L.
- `QUIET`, `SHEET`: the empty border and the side of the sheet, in modules.
- `runs(row)`: the dark runs of a row as `[first, end)`.
- `codePath()`: the code as the path of an SVG, one unit per module.

## Invariants & assumptions

- The modules are stored, not computed, so the page does not load an encoder.
  To change the link, change `CODE_LINK`, take the modules from the failing test
  and put `codePath()` into `figures/code.html`.
- The border is four modules wide, as the standard asks.

## Example

`runs("##.#")` is `[[0, 2], [3, 4]]`.

## Tests

`code.test.ts` compares the modules with an encoder and the figure with the
modules.
