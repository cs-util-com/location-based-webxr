# cut-pictures.ts

**Purpose:** what a sheet that was cut is saved as, for every page that saves one.

## Public API

- `picturesToSave({ upper, bottom?, actions?, leftOut? })`: `frames`, `image`, `bottom` and `actions` of a `SaveRequest`. Rejects when the browser cannot write a picture.

## Invariants & assumptions

- `upper` is written as it is given: whether the body stays still while talking is the caller's choice, and `steady` of the request has to say the same.
- `leftOut` counts from 0 (back) to 11 (defeated face down). An action that was left out is `null`; a lower row with nothing in it is not written.
- One picture is written after the other, so that a phone holds one canvas at a time.

## Tests

`cut-pictures.test.ts` (each drawing in its cell, sizes, left out ones, a sheet of four).
