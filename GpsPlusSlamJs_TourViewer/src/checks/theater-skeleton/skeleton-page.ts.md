# skeleton-page.ts

## Purpose

Runs `theater-skeleton.html`: wires the store, the fingers, the stage, the names, the panel, the characters of this device and what is kept.

## Public API

- `startSkeletonPage(document)`. Throws when the page has no element that is needed.
- `window.__skeleton` (`SkeletonProbe`): what a browser test sees.

## Invariants & assumptions

- What is under a finger, in this order: the knob of the ring, a name, a point or a line (`point-hit.ts`; a line only for a tap), a copy, a drawing of the sheet, the ground.
- A skeleton is kept when a step ends, never during a drag. One that is the guess is not kept. When the browser does not keep it, the page says so and names the way to copy it. That line stays, and has no ✕: only what went wrong once can be tapped away.
- A kept skeleton from before anything could be held gets what the picture shows. "Something stiff" begins with that as well, or else with a stick straight up through the hand.
- A drawing opens only while no figure is fetched or saved.
- While a new cut is being saved, from the moment it is asked for until it is there or failed, no drawing and no way of talking can be opened, whichever figure is on the canvas: the page says whose cut it is. Only one is saved at a time, and one that is finished meanwhile would be lost.
- A tap with a finger on the canvas sends no click: the sheet that it opens comes up under that finger, and the click would close it or press a button in it.
- "Show the figure" goes as near as all names need, whatever of the copies is out of sight then.
- `?show=` with the name of a movement (`copyAsked`) opens the page at that copy, for every figure that is shown then. "Show the figure" still goes to the figure.
- The walk of a character has its key as seed, so it always walks its own way. A sheet that could not be saved has that of its file, until it is saved and gets a key of its own.
- With a sheet that has a strike the first view shows its copy together with the figure, where the figure stays 112 pixels high or more and no arm of the three is cut off: on a phone held upright and on a desktop, not on a phone held sideways.
- What went wrong with a file goes away by a tap on it.
- Each word about a fault stays its nine seconds, whatever is said after it, and several stand below each other.
- `drawings()` of the probe: how many the figure has, and for strike, cast and guard `bent`, `as it is` or `missing` with the measured share.
- The pictures of a figure that could not be saved are kept beside the store until it is saved or another one is shown. What a finger does to it meanwhile is kept under the key of its file. Once it is saved, the figure on the canvas is that character, and what is corrected from then on is kept with it.
- "Save it again", for a sheet and for a new cut, waits, also behind another figure of which nothing came, and shows that it does, until the characters that were deleted before are off the device. Undo can be pressed meanwhile; then it tries at once.
- When its file is opened again, the new figure takes over what the canvas has at that moment, with what a finger is still dragging.
- While a figure is made ready, a drawing is marked or a new cut is saved the copies stand still, but for one that is dragged, tapped or bent by the slider or a corrected point, or a view that is moved: a browser writes pictures only when it is idle, which it hardly is while they move. With 16 drawings that was 15 seconds against 2. The line at the top says so also when the new cut is saved behind another figure.
- The shown name is that of the list, so a name is changed in one place. What is said of a save and of a fault has it, too.
- When the shown character is deleted the newest other one is shown, else a built-in one; Undo shows it again, unless a figure that is not saved or never will be (one alone) is on the canvas, or a picture is on its way: then it is only in the list again. One that is deleted while it is fetched is not shown.
- A picture that cannot be opened does not keep a deleted character on the canvas.
- The notes stand between the lines and the dock, beside the card in a wide window, or over an open sheet, which is so much less high then: they cover no button. For that `--lines-high`, `--dock-high` and `--notes-high` have the heights of these. More notes than fit are scrolled.
- A tap goes through a short note without a button to the canvas behind it: how high it stands depends on the font and on the panel, and it can lie over a copy. One about a fault takes the tap, for several of them are scrolled.
- The keyboard focus is at "Save it again" once more when that failed, and at the name of the figure when it is saved.
- A new cut takes the place of its character without moving the view (`mending-desk.ts`), whatever was asked for meanwhile and whatever became of that: the canvas never goes on showing the one that was replaced, for what is corrected on that is lost. So it cannot be chosen while its cut is being saved, and it is not the one that follows a deleted character then.
- A new picture closes all sheets but the one with an open question for a name. When several files come at once, one that was refused is told in a note as soon as the next one takes its card away.
- The list is read anew when the page comes to the front.
- Ctrl+Z does nothing while a sheet is open.
- The error reports start before all other code: the page imports `src/characters/monitor-start.ts` first, and `#new` has their switch.
- The address is read once (`makerAsked`). With `start=new` the newest character is not fetched.
- Escape closes the uppermost sheet, else the panel of a point, and takes the key with `preventDefault`. With neither open the key is left alone: in the dialog of the Tour Editor it closes that.
- The page tells the one around it when it may be taken away (`offerEndOfWork`): it closes its sheets, which starts the save of a new cut, ends the Undo offers, and waits for the pictures and saves under way. The answer is `false` when something failed since, or when a figure could not be saved: then a person has to see it.
- The free area, which no panel covers, is the element `#free` of the page.

## Tests

`playwright-tests/theater-skeleton.spec.js`; `character-maker.spec.js` (`start=new`); `editor3d-characters.spec.js` (Escape and the end of the work in the dialog).
