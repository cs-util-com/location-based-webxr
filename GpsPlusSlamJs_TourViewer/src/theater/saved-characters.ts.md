# saved-characters.ts

## Purpose

The characters that the character maker saved on this device, as the theater takes them: who is there, their pictures and their faces.

## Public API

- `createSavedCharacters(open?) -> SavedCharacters`; `open` gives the library, that of this device unless given.
  - `list() -> Promise<{ id, name }[]>` - newest first. Rejects with words to show when the browser keeps none for the page.
  - `picturesOf(id) -> Promise<{ frames, bottom? }>` - its sheet and its lower row, for `add-actor.ts`. Rejects when it is gone.
  - `actionOf(id, i) -> Promise<{ size, picture } | null>` - one of the eight drawings of a sheet of 16 below those, 0 for the strike. Rejects when the character is gone.
  - `leftOutOf(id, index) -> Promise<{ size, picture } | null>` - drawing `index` of the sheet when a person left it out and can take it in again; one of the lower row with the picture of the whole row. Rejects when the character is gone.
  - `paintFace(id, canvas)` - head and shoulders over the whole of a square canvas; `id` may also be that of a character this page paints itself. Rejects when the picture cannot be read; paints nothing when nobody is in it.

## Invariants & assumptions

- **It only reads.** Characters are made, named and deleted in the character maker.
- A library that could not be opened is opened anew at the next question.

## Example

```ts
const saved = createSavedCharacters();
const [first] = await saved.list();
```

## Tests

- `saved-characters.test.ts` - names, sheets, lower rows, a library that opens only the second time. The faces are seen in `playwright-tests/theater-cast.spec.js` and `character-try-out.spec.js`.
