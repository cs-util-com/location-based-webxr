# characters.ts

## Purpose

Who can be played: the king, the jester and the squirrel, how large they are and who paints them, and beside them the figures that a play has of its own.

## Public API

- `isOffered(libraryId, figures?)` - whether it can be played: this page paints it, or it is one of the play's own `figures`.
- `characterOf(libraryId) -> Character | undefined` - `size` and `paint()`, which makes the pictures, and for one with a picture of its own `instead`, how it is drawn when no figure can be made of that; `undefined` for one that this page does not paint. `isPainted(libraryId)` tells the two apart.
- `sizeIn(figures, libraryId) -> FigureSize` - how large it is in a play with these `figures`. Never throws: one that nobody knows is as large as a person.
- `PERSON` - the size of a grown person.

## Invariants & assumptions

- A scene names a character by the id of the library it comes from (`builtin:king`, `own:<id>` for one of its own, `own-figure.ts`). An id is never given to another character.
- **One that is unknown is never drawn as the king**: that would look like a take of the king. `own-looks.ts` draws it.
- How large somebody is follows from the play alone, so that nobody has to wait for a picture to know it.
- The king and the jester are 1.7 m tall with the head at 1.36 m, about a grown person, so they are played from inside.
- The squirrel is 0.3 m tall with its head at 0.24 m, so it is held in front of the phone (`figure-place.ts.md`).

## Example

```ts
const { sizeM } = sizeIn(scene.figures, actor.libraryId);
```

## Tests

- `characters.test.ts` - three characters, each with its own look, who is played from inside and who is carried, a figure of the play's own, a character nobody knows.
- `page-view.test.ts` - which characters the strip offers. `scene-player.ts` and `take-maker.ts` use the sizes in the tests of the director.
