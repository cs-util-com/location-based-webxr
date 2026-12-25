# Theater scenes: the shared parts

What the two `theater-scenes-*` variants have in common. A variant adds only where things are: its `main.js` and `style.css`.

- `data.js` - fifteen made-up scenes, what is in the file that is opened, and `STATES`, every state that the strip at the bottom leads to. The time is fixed (`NOW`), so that "today" stays today.
- `words.js` - what a scene is called and what is said about it; pure functions.
- `shelf.js` - `createShelf(state)`: the scenes, which one is open, and all that can be done with them. Everything is in memory; a wait is a timer. It is a plain module and no Redux store, because these pages have no build step and nothing here is meant to be taken into the app.
- `parts.js` - the stage with the figures, the strip of takes, the name, the questions, and `mountPage`, which draws a page anew after each change.
- `panel.js` - the strip that switches states. The address keeps the state: `index.html#fifteen` opens with fifteen scenes.
- `scenes.css` - the common look over `design.css`, with every colour of its own as a variable. `design.css` is a copy of the package's, so that a page also works when only this folder is served.
- `pictures/` - the king, the jester and the squirrel, drawn once from the pictures that the theater paints in code.
- `page.test-helper.js` - for the tests only: opens a variant's real page.

The states: `first`, `one`, `four`, `fifteen`, `opening`, `opened`, `again`, `other`, `voiceless`, `large`, `tab`, `waiting`, `delete`, `clear`.

## What holds in both variants

- **A file becomes the open scene.** While it is opened, nothing else can be tapped but Cancel, which leads back to the scene that was open.
- **A file never changes a scene that is there.** Opened again, it becomes a second copy. The copy carries the number and the line "Second copy, opened today, 20:30"; the first one stays as it was. A copy with a name of its own shows no number.
- **An empty scene is never listed.** "New scene" is not offered on an empty one, and one that is left empty is gone.
- **The order of the others is by day** and does not change when one is opened.
- **A name that is being written is kept** whatever is tapped next; Escape drops it.
- **After deleting, no scene opens by itself.**
- **A take that nobody decided about** is a dashed outline in the strip, and the line above Start AR counts them.
