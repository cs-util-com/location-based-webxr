# cast-slice.ts

## Purpose

Where a person is on the page on which they put together who plays: which layers are open, what is being chosen, what runs and what was said. The play itself is in `theater-document.ts`.

## Public API

- `castReducer`, `castActions`, `CastState`; `CastRootState` - the state of the page with this slice as `cast`.
- `mayCallOff(busy)` - whether going back may end what runs: nothing is written.
- `layersOf(cast) -> number` - how many layers lie over the start page: the stage, an open figure or the text, a sheet, and the name behind the sheet it came from. `layerClosed` closes the topmost, so it takes as many of them as this says.

## Invariants & assumptions

- A new step clears what was said about the last one. `castSaid` and `castEnded` end what runs.
- The file that a person chose is not here: `cast-editor.ts` holds it, for it is no value.
- `textDraft` is the text as far as it is typed since its page was opened, and `textBefore` what the play had then; an undo on the page opens it anew. `textRead` is behind `textDraft` for a moment while a long text is typed, until `textCaughtUp`. `textLeft` is for a text that was taken out: of `textBefore` only the script stays then, for the ids of its lines. The sheet `speakers` holds who was chosen for its names. A figure and the text are never open together.
- `nameDraft` belongs to the open figure and goes when another one is opened or none is.
- `cuts` has the figures that were cut from a sheet since the page was opened, by their ids, also those that the play does not have now: an undo brings one back, and with it the way to its whole picture. One without a name yet has its `poses` in the sheet `name`, and they are gone with it.
- `behind` is by the id of a figure, whose picture never changes, so it is never wrong later.
- What the library holds is kept when the page closes, to be shown at once the next time.

## Example

```ts
dispatch(castActions.figureOpened({ actorId, tab: "head" }));
```

## Tests

- `cast-slice.test.ts` - the layers, going back from a name, what is said.
