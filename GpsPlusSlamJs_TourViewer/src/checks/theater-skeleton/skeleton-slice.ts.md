# skeleton-slice.ts

## Purpose

What the page is about: the figure, its skeleton with every step back, what is selected, where the copies stand, and the view.

## Public API

- `pageReducer`, `pageActions`, `pageStart(kept?)`, `SkeletonPageState`.
- `mayUndoReplace(state)`: whether Undo of a delete may put that character onto the canvas again. Not while a picture that a person opened is on its way (`opening`, counted by `pictureAsked` and `pictureSettled`), and not in the place of a figure that is not saved or never will be.

## Invariants & assumptions

- All that one finger did to a point is one step. Settings, what a hand holds and the way back to the guess are steps too. Whatever is done while a finger still holds a point makes a step of the drag first, so nothing is lost.
- The places of the copies, the strength and the view are no steps: they change nothing of the figure.
- Up to 200 steps are kept, until another figure is shown.
- `unsaved` is there for a figure that should be a character and could not be saved: the reason, and whether it is tried again. `savingEnded` counts only while the figure of that key is shown. With `saved` it becomes that character, and its steps stay.
- `unsaved.isCut`: it is the new cut of a character that is not saved, not the character. `cutTaken` ends that, when the cut is saved or not wanted any more, and nothing else: another figure can be on its way at that moment. So it can when `cutNotSaved` begins it.
- `figureChanged` gives the figure other pictures: the skeleton and all steps of Undo are carried over to its new edge, or to `oldRest`, where the figure of before stands in the new pictures (`carried-skeleton.ts`), and a point that is still the guess becomes the new guess.
- Of the drawings only names, sizes, shares and what is left out are here.
- Pictures, meshes and three.js objects are kept beside the store.

## Tests

`skeleton-slice.test.ts`.
