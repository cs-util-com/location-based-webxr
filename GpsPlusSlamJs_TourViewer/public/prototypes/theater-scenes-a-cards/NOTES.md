# Theater scenes A: cards

Everything is on one page. The open scene is the large card on top, with Start AR on it; the others are tiles below, two side by side. A tap on a tile opens it, and it goes to the top. The shared rules and states: `../theater-scenes-shared/README.md`.

## Decided

- A tile shows the figures on their stage, and the length at the end of the strip: who plays is seen before a word is read.
- "New scene" and "Open a file" stand above the tiles and not behind them, so that fifteen scenes do not push them away.
- Copy and delete sit behind the three dots of the open card. A tile has no buttons: it is one target.
- The colour below a figure's feet is the colour of its takes in the strip.
- Sideways the open card stays on the left while the tiles scroll on the right.

## Tested

- `main.test.js`: in every state at most one filled button and no word that only a developer knows; no list on the first visit; a tapped card goes to the top and keeps a name that was being written; the others after deleting; the copy is marked and the first one is not.
- `../theater-scenes-shared/`: the words, the copies, the file, and that no class name collides with `design.css`.
- Looked at in Chromium at 360 x 740, 412 x 915 and 915 x 412. Not tried on a phone and not by a person who does not know it.

## Open

- Start AR is in the middle of the screen on an upright phone, not at the lower edge.
- "Save a copy" takes two taps; most people will find it only through the warning.
- More than about thirty scenes need a search or months as headings.
- Emptying the bin, recordings that cannot be read, and saving the log have no place here yet; the three dots are meant for them.
