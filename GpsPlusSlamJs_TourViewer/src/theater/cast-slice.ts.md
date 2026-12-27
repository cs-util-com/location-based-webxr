# cast-slice.ts

## Purpose

Where a person is on the page on which they put together who plays: which layers are open, what is being chosen, what runs and what was said. The play itself is in `theater-document.ts`.

## Public API

- `castReducer`, `castActions`, `CastState`; `CastRootState` - the state of the page with this slice as `cast`.
- `canCallOff(busy) -> boolean` - nothing is written yet, so that going back may end it.
- `layersOf(cast) -> number` - how many layers lie over the start page: the stage, an open figure, a sheet, and the name behind the sheet it came from. `layerClosed` closes the topmost, so it takes as many of them as this says.

## Invariants & assumptions

- A new step clears what was said about the last one. `castSaid` and `castEnded` end what runs.
- The file that a person chose is not here: `cast-editor.ts` holds it, for it is no value.
- `nameDraft` belongs to the open figure and goes when another one is opened or none is.
- `cutFrom` is about the last figure that was cut from a sheet, by its id; `null` as the id while it has no name, and gone when the person goes back from there.
- `behind` is by the id of a figure, whose picture never changes, so it is never wrong later.
- What the library holds is kept when the page closes, to be shown at once the next time.

## Example

```ts
dispatch(castActions.figureOpened({ actorId, tab: "head" }));
```

## Tests

- `cast-slice.test.ts` - the layers, going back from a name, what is said.
