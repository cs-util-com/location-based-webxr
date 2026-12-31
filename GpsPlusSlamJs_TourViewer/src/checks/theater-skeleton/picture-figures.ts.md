# picture-figures.ts

## Purpose

What a person brings as a file becomes a figure: a sheet of drawings and a character's own file are saved as a character first, a picture of one figure is only shown.

## Public API

- `createPictureFigures({ cutter, library, storage, accept, say, saved?, figureOf?, savedFigureOf?, alone? })` gives:
  - `open(file)`: a `FigureChoice` for whatever a person opens. A character's file (`isOwnFile`) is imported, also one of 16 drawings that lost its record; everything else goes to the cut.
  - `keep(key, skeleton)`: keeps the skeleton of a figure, `null` for the guess, and says whether the browser did. The page keeps all of them this way, so that a save under way hears of each.
  - `saveAgain(key, request, skeleton, room?)`: saves what could not be saved, once `room` has resolved. Other pictures do not wait for that. Rejects as the library's `save` does.
  - `leaveOut({ libraryId, skeleton, index, isOut })`: writes into the record that a drawing is left out or taken in, and gives the record and the figure as it is then (`null` where only the mark changes).
  - `recut({ libraryId, skeleton, cut, talk, before })`: saves another cut as a new character in place of the old one, and gives its figure. `before` is where the old cut had the first drawing in the sheet.
  - `idle()`: resolves when no picture is on its way any more.
- `SHEET_TALK`: how a sheet talks that was just opened.
- `accept` is the flow of an import (`character-import.ts`), which asks for a missing name; `null` means that nothing came of it and the person knows.
- What cannot be opened rejects with the name of the file and the reason.
- `say` gets what became of a picture when another figure is shown by then. `saved` gets the record of each new character and the key of its file, before anything else can happen.
- `pastedFile(blob)`: a picture without a file as one.

## Invariants & assumptions

- One picture after the other, from the first step of its cut to the end of its save: two at once would take the same free name. The one that waits says so. A fault of one does not hold the next.
- The figure is made before the save, from the very pictures that are saved. What cannot be shown does not become a character, and what is shown is what opens the next time.
- A sheet is saved without a name, so the library gives the next free "Guide N", and with the steady body: the box of a skeleton is made of the mouths and the back, so one that was kept for a sheet goes on to fit.
- The skeleton that is kept under the file's key goes over with the save, before the one inside of the file. It leaves its old place only once the library has it.
- What is corrected from a failed save on goes with the character that the next try makes, however that is started, also the way back to the guess and also what the small storage had no room for. Then it is forgotten here: the next character of the same file begins anew. When there is no room for it, the record says `isSkeletonLost` and it stays under the file's key.
- A save that fails gives the figure with `unsaved`: its request and the reason. Nothing of it is in the library, so the next try leaves one character. Where the browser keeps none at all, nobody is asked to open the file again.
- A character's file of four or eight drawings that lost its record cannot be told from a drawing and is cut as one. One of 16 is known by its size and by where its first row stands, and is imported.
- `leaveOut` and `recut` wait for their turn as pictures do. Both carry the skeleton over by the crown, the feet and the middle of the resting drawing when the edge of the figure moves: only the mouths and the back make that edge. A new cut can also give the resting drawing itself another edge, so `recut` goes by where the old edge was in the sheet.
- `leaveOut` writes the record first, then the skeleton. All pictures stay.
- `recut` takes the name, the time and what is left out from the old character, writes the skeleton with the new one, and removes the old one last. A skeleton that found no room beside the old one is written once more after that. When that cannot be removed both are there, and the words say so. A drawing that was left out and is not found by the new cut is gone.
- The same file opened twice makes two characters.
- What the cut does not know for a sheet, such as one whose background cannot be taken away, is taken for one figure alone. It says that it is not saved, also when another figure came after it.

## Tests

`picture-figures.test.ts` (the page closing at each file of a save, a failed save and its repetition, a point corrected during a save, the files of 4, 8 and 16 drawings, a second picture); `picture-mending.test.ts` (left out and taken in with the same bytes and points, a new cut, the page closing at each file of it, each write failing); `playwright-tests/theater-skeleton.spec.js`.
