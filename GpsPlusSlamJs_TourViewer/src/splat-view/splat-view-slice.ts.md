# splat-view-slice.ts

## Purpose

The state of a page that shows a splat package: which file is open or why it
was refused, and what became of each of its stretches.

## Public API

- `SplatViewState` - `{ file, stretches }`. `file` is null, or
  `{ id, status: "reading" | "open" | "refused", refusal }`; a stretch is
  `{ number, status: "waiting" | "loading" | "loaded" | "refused", shown,
refusal }`. `refusal` is the sentence for the person, or null.
- `splatViewReducer`, and `splatViewActions`: `fileOpening`, `fileRefused`,
  `fileOpened` (the manifest's stretch numbers), `stretchLoading`,
  `stretchLoaded`, `stretchLetGo` (given back: waiting again),
  `stretchRefused`, `stretchShown`.

## Invariants & assumptions

- Every action carries the id of the file it is about. A step of a file
  that was replaced meanwhile changes nothing, so a page may let an old
  read run out.
- A step out of order is ignored (a stretch is loaded only from `loading`,
  let go only from `loaded`, a file refused only from `reading`).
- A stretch can be hidden at any time, also before it is loaded.
- The file, the splats and the three.js objects are not in the store;
  `splat-layer.ts` holds them.

## Tests

`splat-view-slice.test.ts`: the steps of a stretch, letting one go, a refused
file, late steps of a replaced file, hiding through a load.
`splat-view-slice.property.test.ts`: for steps in any order, one of a
replaced file changes nothing, and a status only moves forward, or back to
waiting when a stretch is let go.
