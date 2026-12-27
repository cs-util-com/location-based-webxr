# start-page.ts

## Purpose

Draws `start-view.ts` into `#start-page` of `theater.html` and hands on what is tapped there.

## Public API

- `createStartPage(main, { director, pictureOf, start, onTap }) -> { render(view), focusCast() }` - throws when an element is missing.
  - `focusCast()` - puts the focus on the way to who plays, for whoever comes back from there; on that to a new play where the card has none.
  - `start` - goes into AR.
  - `onTap(run)` - wraps a tap that must not hit what has only just come up in that place.

## Invariants & assumptions

- "New play" and "Who plays" on the card lead to the cast page (`cast-editor.ts`); a name that is being written is kept first.
- It decides nothing: what is up (`more`, `question`) is in the store, and the dialog follows it. Escape, the back gesture and a tap beside the dialog ask the store to put it away; it stays while something in it still runs. A tap on its own edge, between the buttons, is no tap beside it.
- **The second tap of a finger that puts the dialog away starts no AR**: the main button lies right below it and hears no tap until the page has settled (`onTap`). At any other time it answers at once. The buttons further up are not guarded: "Save a copy" is tapped as soon as a name is done, and a tap that is dropped there is a copy that somebody believes to have.
- The question takes the place of what is behind the dots in the same dialog. The focus goes to its heading part, not to a field, whose keyboard would cover it, and afterwards back to the dots. Where those are gone, as while the next scene opens after a deletion, it goes to the card, and from there to the dots when the card greets a first visit and is no box of its own.
- What was said stands on the page and in the dialog, since the page behind that is out of reach. What only says how things are is there for a screen reader alone.
- A tile that is tapped is seen going to the top (view transitions), not where less motion is asked for or the browser has none. A change that comes meanwhile is drawn with it.
- A tile is made once for each scene and drawn again only when it changed. The focus goes to the card when the tile that had it is gone.
- A tile has a button of its own below it only where its scene can be deleted there.
- The same file can be chosen twice in a row.
- The name is written into the store with each letter and into the scene when the dialog is put away; Escape in the field takes it back.

## Example

```ts
const page = createStartPage(main, { director, pictureOf, start, onTap });
page.render(startView(director.getState()));
```

## Tests

- `theater-page.test.ts` - in jsdom: cards, tiles, name, file, copy, questions, focus.
- `playwright-tests/theater.spec.js` - sizes, what is behind what, and a file from here to a new scene.
