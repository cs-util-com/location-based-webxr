# Theater scenes B: one scene

The page is about the open scene only: its figures large, its takes with names, Start AR at the thumb. One line below it, "3 other scenes", brings up a sheet with the others, New scene and Open a file. The shared rules and states: `../theater-scenes-shared/README.md`.

## Decided

- What is used often keeps its place at the lower edge in every state: Start AR, Cancel or Try again, and the line to the others.
- The strip has heads and names, as in AR, so that a scene is recognised by its takes as well.
- "Save a copy" and "Delete" are in sight, since the page has room for one scene.
- With one scene the line says "New scene or open a file"; no count of nothing.
- After deleting, the page itself shows the others, without a sheet over an empty page.

## Tested

- `main.test.js`: in every state at most one filled button and no word that only a developer knows; only the start on the first visit; another scene from the sheet; the others after deleting; the question before deleting and the saved copy in it.
- `../theater-scenes-shared/`: the words, the copies, the file, and that no class name collides with `design.css`.
- Looked at in Chromium at 360 x 740, 412 x 915 and 915 x 412. Not tried on a phone and not by a person who does not know it.

## Open

- The other scenes are one tap away and not seen: whoever looks for one has to know that it is there.
- On a small phone a message above Start AR covers "Save a copy" and "Delete" until the page is scrolled.
- A new scene leaves the middle of the page empty.
- Emptying the bin, recordings that cannot be read, and saving the log have no place here yet; the row with "Save a copy" is meant for them.
