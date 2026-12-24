# characters.ts

## Purpose

Who can be played, and how large they are.

## Public API

- `isOffered(libraryId)` - whether this page can draw the character, and so offers it.
- `characterOf(libraryId) -> Character` - `size` and `colour`, the mark on the strip. Never throws: a character this page does not know is the king.

## Invariants & assumptions

- A scene names a character by the id of the library it comes from (`builtin:king`). An id is never given to another character.
- The king is 1.7 m tall with his head at 1.36 m, about a grown person, so he is played from inside.

## Example

```ts
const { size } = characterOf("builtin:king");
```

## Tests

- `page-view.test.ts` - which characters the strip offers. `scene-player.ts` and `take-maker.ts` use the sizes in the tests of the director.
