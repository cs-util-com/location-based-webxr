# drawing-panel.ts

## Purpose

The sheet of one drawing, large, with the sliders of the cut while the picture is open, and the sheet "How it talks".

## Public API

- `createDrawingPanel(document, { sheets, opened, pictureOf, cutOf, mark, cutMoved, talkChosen, left, isFree }) -> { open(index), draw(figure, mending, isBusy) }`.
- `left` is called when one of the two sheets closes, whatever closed it, and the other is not open.
- `isFree`: whether a cut can be changed now; it says why not. Asked before "How it talks" opens. Who calls `open` asks before.
- Throws when the page has no element that is needed.

## Invariants & assumptions

- The sliders and the talk style are each in one place: the sliders in the sheet of a drawing, the talk style under "More". Both are there only for a picture that was opened on this visit and is a character. For another character one line says that its picture has to be opened again.
- Beside the open sliders the drawing and its feet, on a dark and on a light ground, stay in sight.
- While the picture is open the drawing is shown as it was cut last, which is not saved yet. Else it is that of the canvas.
- A browser tells a moment later that a sheet was closed. When a drawing was opened since, that is no end yet: a save would begin under an open sheet, and what is moved there would be lost.
- "How it talks" can be pressed while a new cut is being saved, to say why it does not open.
- A sheet whose drawing is not there any more closes.
- The ground behind the drawing and behind the talking figures is one choice (`backdrop-choice.ts`, `ground` of the state). The feet always stand on dark and light.
- "How it talks" plays both ways at the same moment, and only while it is open.

## Tests

`drawing-panel.test.ts` (when a sheet is left, and no way in during a save); `playwright-tests/theater-skeleton.spec.js`; the parts it is made of in `cut-controls.test.ts` and `talk-choice.test.ts`.
