# own-figure.ts

## Purpose

A figure that belongs to one play, like a drawing somebody made: what the play says of it, how large that makes it, and what its picture file is called.

## Public API

- `OwnFigure` - `{ figureId, heightM, crownTop, neck, neckX?, hasMouths?, hasBack? }`.
  - `heightM` - metres from its feet to its crown.
  - `crownTop`, `neck`, `neckX` - the `FigureLayout` of its picture (`figure-warp.ts`).
  - `hasMouths` - the file has three pictures side by side: at rest, the mouth half open and wide open. Without it there is the one at rest.
  - `hasBack` - one more picture, the last: the figure from behind, as it is seen.
- `FigureChange` - what of it can be set once it is there.
- `figureIn(value) -> OwnFigure | null` - the figure in a value from outside; `null` when it is none. Fields nobody knows are left out.
- `sizeOfFigure(figure) -> { sizeM, headM }` - the `FigureSize` of the whole picture.
- `libraryIdOf(figureId)`, `isOwnId(libraryId)`, `figureNamed(figures, libraryId)` - an actor names its figure by `own:<figureId>`.
- `figureFile(figureId)`, `FIGURE_FILE` - the name of the picture file in the folder of the scene, and the pattern of all such names.
- `MOST_FIGURES` - 12 in one play.
- None throws.

## Invariants & assumptions

- The name of the file follows from `figureId`, which is 1 to 40 small letters and digits, so no play can name a file elsewhere.
- A picture file never changes. Another picture is another figure with another id.
- `heightM` is that of the body. A raised hand or a tall hat above the crown makes the picture taller, not the person smaller.
- `figureIn` takes 0.05 to 10 m, a crown inside the picture, and a head of at least a fiftieth of the picture: with less there is nothing to bend, and the size becomes infinite where the crown is at the feet.
- `MOST_FIGURES` rests on what a phone has to hold: a figure with four pictures of 512 x 1024 dots is 8 MB of them decoded and 11 MB of textures with their smaller copies, so 12 are 230 MB, beside the camera and the takes. It is a guess: no phone was measured. A play is acted by one person, take after take, and has far fewer.
- The module knows no other one, so that `theater-document.ts` reaches neither a picture nor three.js.

## Example

```ts
const figure = figureIn(JSON.parse(text)); // null: draw a stand-in
const { sizeM } = sizeOfFigure({ heightM: 1.7, crownTop: 0.15, neck: 0.4 }); // 2 m
```

## Tests

- `own-figure.test.ts` - what is taken and what not, the names, and the height with the crown anywhere.
