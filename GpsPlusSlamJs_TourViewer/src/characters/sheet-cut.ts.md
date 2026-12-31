# sheet-cut.ts

Find poses on a sheet after `utils/cut-background` removes its background. The sheet uses the framework's `CutError` constructor with additional phases and codes so that the Worker can recognise every refusal. Empty columns separate the poses, or `sheet-pieces.ts` finds their shapes where columns overlap.

## Public API

- `CutError(phase, code, message, detail)`: every refusal, with the step (`CutPhase`: read, background, poses, align, check), a code and the words the page shows.
  - Codes: `not-image`, `decode`, `too-big`, `too-small`, `checkerboard`, `busy` (also for a picture that is almost all figure), `empty`, `joined`, `extra`, `missing`, `rows` (two rows that are not four and four), `rows-joined` (a drawing reaches from one into the other), and `cell-crossed` and `cell-empty` of a sheet of 16 (`sheet-grid.ts`).
- `findFigures(alpha, w, h, s): Figures`: the poses left to right, those of an upper row first, `{ runs, gaps, minGap, owner?, rows?, rowsTouch? }`, each run with its columns, its top and bottom row and its mass.
  - **Two rows** (`sheet-rows.ts`) are asked for before anything else: with the columns apart they are four groups of columns, too. `rows` is how many drawings each has. In each row a shape too light for a pose, by the measure below, belongs to the pose nearest to it; one that is too far from all counts as a drawing.
  - **By columns first**, in one row: groups of columns with figure pixels, joined across gaps narrower than `minGapFrac * w`, specks under `specFrac` of the largest dropped. Four groups are the answer, with no `owner` (a pose is everything in its columns), unless one is too light for a pose (a drawing) or holds two shapes that are each heavy enough for one (two figures). Heavy enough is `poseFrac` of what one figure has: of the second lightest group, and at least of half the heaviest.
  - **By shapes otherwise** (`sheet-pieces.ts`): four shapes, each heavy enough for a pose by the same measure, with `owner` naming the pose of each pixel; `gaps` are then 0 or negative where the poses share columns. A loose piece too far from every pose and of at least `specFrac` of the largest counts as an extra shape; a smaller far one is left out.
  - When neither way gives four, the count nearer to four is returned, for the refusal.
  - Never splits a connected piece: figures joined by a solid bridge, however thin, are refused as touching. A bridge below half alpha (a glow, a faint shadow) does not join.
- `diagnoseCount(runs)` and `countError(figures, w, h)`: why a count is not four (joined poses, extra shapes, none, missing) in words, with the runs for the page to draw.

## Invariants

- Never reads outside the image; never mutates its input.
- A pose's bottom row is its lowest row with at least 2 figure pixels, so a stray pixel does not move the feet.
- **Pose gap** (`minGapFrac` 0.001-0.016, poses 31-140 px apart at 1264 x 848): four poses found everywhere; 0.03 joins the closest pair. The default 0.004 has a wide margin.

## Example

```ts
const figures = findFigures(cut.alpha, image.width, image.height, settings);
```

## Tests

- `sheet-cut.test.ts`: flat and alpha cuts, eye whites kept, pose finding off the quarters, specks, count words.
- `sheet-cut-shadow.test.ts`: shadow 190-245 x noise 0-8 at the defaults, outlined grey figures above a shadow, a pale coloured figure without an outline, the eaten band of a grey figure without an outline (165 kept, 167 eaten at noise 4), the island filter on injected specks.
- `sheet-two-rows.test.ts`: two rows (see `sheet-rows.ts.md`).
- `sheet-crowded.test.ts`: poses that share columns (see `sheet-pieces.ts.md`), and the frames of three sheets with empty columns, pinned byte for byte.
- `sheet-comparable.test.ts`: which pieces count as a pose (see `sheet-pieces.ts.md`).
- `sheet-cut.property.test.ts`: varied size, colour and noise: nothing lost, nothing leaked, four feet; a seeded light grey sheet whose arm tip a random run once lost; the generator closes every outlined figure, over several sizes, a share whose raised arm ends on a whole pixel column, and talking bodies shifted far sideways.
- Synthetic sheets come from `test-support/synthetic-sheet.ts`; no real picture is used in the tests. Every synthetic figure drawn with an outline (`outline` above 0) is closed by it (pinned by the generator test above; its drawing window follows from the pose's shapes, so no part is clipped); a sheet drawn with `outline: 0` is open by design. An open edge on a light colourless fill is taken as shadow by design, so a generator gap would read as a cut defect.
