# characters.ts

## Purpose

Who can be played: the king, the jester and the squirrel, how large they are and who paints them.

## Public API

- `isOffered(libraryId)` - whether this page can draw the character, and so offers it.
- `characterOf(libraryId) -> Character` - `size`, `colour`, the mark on the strip, and `paint()`, which makes the pictures. Never throws: a character this page does not know is the king.

## Invariants & assumptions

- A scene names a character by the id of the library it comes from (`builtin:king`). An id is never given to another character.
- The king and the jester are 1.7 m tall with the head at 1.36 m, about a grown person, so they are played from inside.
- The squirrel is 0.3 m tall with its head at 0.24 m, so it is held in front of the phone (`figure-place.ts.md`).

## Example

```ts
const { size } = characterOf("builtin:king");
```

## Tests

- `characters.test.ts` - three characters, each with its own look, who is played from inside and who is carried, a character nobody knows.
- `page-view.test.ts` - which characters the strip offers. `scene-player.ts` and `take-maker.ts` use the sizes in the tests of the director.
