# cut-controls.ts

**Purpose:** "Adjust the cut": the sliders, the box for a ground shadow, the way back to the usual settings, and the words for what became of a new cut. For the maker and the page of the skeletons.

## Public API

- `createCutControls(box, changed) -> { show, tell }` fills `box`. `changed(cut)` gets a whole `CutChoice` after each move; the controls show it already. `show(cut)` sets them without calling `changed`. `tell(line)` writes the line under the sliders.
- `CutLine { is, text }`, `NO_LINE`, `CUTTING`, `cutDone(cut, specks)`, `cutRefused(error)`: that line. The last one says that the last good cut is still shown, which the page has to hold true.

## Invariants & assumptions

- Ranges and steps are those of `CUT_SLIDERS` (`maker-draft.ts`), the class names those of `maker.css`; the other page styles them itself.
- How light a shadow may be cannot be set while none is looked for.
- Nothing is cut here. The page waits a moment after the last move, since each move of a finger comes as a change.
- The ids are fixed, so a page has these controls once.

## Tests

`cut-controls.test.ts` (each slider sets its own setting, the shadow box, the way back, the lines); in use in `character-maker.spec.js` and `theater-skeleton.spec.js`.
