# cast-editor.ts

## Purpose

Putting together who plays, outside of AR: a new play, somebody on its stage, another picture, a name, a height, a neck.

## Public API

- `createCastEditor(options) -> CastEditor`
  - `begin()` a new play with an empty stage; `open()` the stage of the open one; `back()` closes the layer on top, `close()` all.
  - `ask("new" | "open")`, `pick(source)`, `type(name)`, `add()` - whom to choose, for somebody new or the open figure; then the name; then the stage.
  - `write(name | null)` its name as far as it is written, `rename(name)` when the writing is over, `storeWritten()`, name and text, when the page may be gone in a moment.
  - `useWhole()` - the one that was cut from a sheet of poses is the whole picture instead: the one that waits for its name, or the open figure.
  - `setHeight`, `setNeck`, `takeBehindAway`, `remove`, `confirmRemove` - the figure that is open.
  - `undo`, `redo`, `prove`, `tab`, `show`, `readLibrary`, `lookOf(actorId)`.
  - `text` - the page of the text (`text-editor.ts`). It is settled when that page or this one closes, before an undo, and when this one opens. Where what is typed says nothing new, as an empty line, there is no step: an undo or a redo only takes it off the paper, and no other step with it.
  - Nothing rejects. What went wrong is in `cast.said`, and the play is as it was.

## Invariants & assumptions

- **Each change is one step of the scene's undo.** The page undoes only steps about who plays and what they say: a take that was kept in AR would go here without being seen.
- **A picture is on the disk before the play names it**, for a new actor (`add-actor.ts`) and for another picture alike.
- An empty stage is not written until somebody is on it. A play to which nothing was done and that is left empty gets those of a new one. **One that was emptied stays empty** while something can be undone or done again, or a take is not in the play yet: that needs who was taken out. "New play" keeps such a one as well. **Its stage is always empty**: a play that has those of a new one and nothing else is emptied by it, and what was tried there and undone is forgotten.
- What the start page said is over when this one opens, and the other way round when a person goes back. What came of AR is told on the start page.
- **A file that is surely a sheet of poses is cut without a question** (`sheet-figure.ts`), for somebody new and for another picture alike. The page says so, and the whole picture is one tap away as long as the page is open: before the figure has a name, or later as one step of the undo. The page keeps the chosen file of each figure for it, so a second sheet, taken or not, costs none its way back. A file of which that is not sure, or that cannot be cut, is a whole picture as ever; a cut that broke down is logged.
- Only the reading of a picture, the cutting of its poses, the reading of a file or of what was copied, and a copy, can be called off by going back. The Worker that cuts ends then, and what still comes is dropped. While something is written nothing closes. One thing runs at a time: the text is not opened while a sheet is cut, and nobody is picked while a text comes in.
- **A name that is being written is taken before anything else is done**: a back gesture and a page that is put away do not tell its field. However often it was stored by then, one writing is one step of the undo, and giving it up brings the name from before it back. One that cannot be had is said once the layer is closed. While something runs it stays in the field. So it does while takes are being deleted, when nobody can be changed: that is said, and the figure stays open until the name is taken.
- Two who play never have one name (`actor-names.ts`); capitals do not tell them apart. Nor has anybody the name of somebody who is out of the play with a take in the bin, which brings them back.
- **What does not fit is said before anything is chosen, read or written.** A play has room for so many who play and so many figures of its own; those that the page paints cost no figure, and another picture takes the place of the one before it (`fullOf` of `theater-document.ts`).
- Another picture keeps the height. A figure cut of its background is a new picture, so the undo brings the old one back.
- Somebody with takes is asked about first. Nobody is removed while a take waits for its decision.

## Example

```ts
editor.ask("new");
await editor.pick({ is: "file", file });
editor.type("Ada");
await editor.add();
```

## Tests

- `cast-editor.test.ts` - on the files of a scene: a new play that stays empty, the order of the writes, names, failures, going back, each step and its undo, the background, removing with and without takes. `cast-page.test.ts` - through the page.
