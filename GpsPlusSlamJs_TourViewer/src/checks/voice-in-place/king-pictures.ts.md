# king-pictures.ts

## Purpose

Paints the king's six pictures in code: head and body, each from the front, from behind and in profile. No image file is loaded.

## Public API

- `paintKing() -> { head, body }`, each `{ front, back, side }` of `{ texture, widthM, heightM }`. Needs a document with a 2D canvas; the caller frees the textures.

## Invariants & assumptions

- Front and back differ in colour, not only in detail: a red robe and a face in front, a blue cloak and hair behind. It has to read at 4 m.
- The profile looks to the right of its picture.
- All shapes are given in metres from the picture's upper left; the head's mouth and the body's height fit the distances in `king-figure.ts`.
- The white rim of the cut comes from `character-canvas.ts`, so he matches the app's other card figures. Its own back is plain card, so each back here is painted as a front.

## Example

```ts
const king = createKing(paintKing());
```

## Tests

- `king-pictures.test.ts` - the size in metres, also when the painter shrinks a picture.
- The drawing itself is judged by eye.
