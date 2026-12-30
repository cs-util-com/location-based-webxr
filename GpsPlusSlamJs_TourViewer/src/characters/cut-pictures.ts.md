# cut-pictures.ts

**Purpose:** what a sheet that was cut is saved as, for every page that saves one.

## Public API

- `picturesToSave({ upper, bottom?, actions?, leftOut? })`: `frames`, `image`, `bottom` and `actions` of a `SaveRequest`. Rejects when the browser cannot write a picture.

## Invariants & assumptions

- `upper` is written as it is given: whether the body stays still while talking is the caller's choice, and `steady` of the request has to say the same.
- `leftOut` counts from 0 (back) to 11 (defeated face down). An action that was left out is `null`; a lower row with nothing in it is not written.
- All pictures are written at once. A browser writes one when it is idle, which a page that moves all the time hardly is: one after the other, each of eleven waited for about a second. The canvases are there anyway, so this costs no more memory than their bytes.

## Tests

`cut-pictures.test.ts` (each drawing in its cell, sizes, left out ones, a sheet of four).
