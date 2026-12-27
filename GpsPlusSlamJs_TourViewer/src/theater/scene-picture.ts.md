# scene-picture.ts

## Purpose

A scene as a small picture: who plays, as they would stand in the room, and below when each of them does. For the card and the tiles of the start page.

## Public API

- `createPictures(pictureOf) -> ShowPicture` - gives an image its character. Each is asked for once, an own figure once for every scene, name and shape it has. One that did not come, or for which an outline stands, is asked for again by the next call; the promise it gives says whether the right one came. An image shows what it was asked to show last, whichever comes last.
- `PictureOf` - `(libraryId, own?) -> Promise<{ src, isOutline }>`.
- `drawScene(doc, play, show) -> HTMLElement[]` - the stage and the strip below it; nothing for `null`, and no strip when nobody has a take.
- None throws.

## Invariants & assumptions

- The figures are those of AR (`theater-device.ts`), painted by the page or from the picture file of the scene, an own one that lost its picture as an outline. That stays so until the picture is drawn anew.
- A picture that does not come leaves the spot on the floor, which has the colour of the lane.
- Lanes have the colours of the strip in AR (`laneColour`).
- The sizes are the variables `--stage` and `--played` of whatever it stands in (`theater.css`). `--tall` is the part of it that a figure takes.
- For a screen reader the stage is one image with the names; the strip is hidden from it.

## Example

```ts
const show = createPictures(director.pictureOf);
card.replaceChildren(...drawScene(document, view.card.play, show));
```

## Tests

- `scene-picture.test.ts` - a picture that comes too late. `theater-page.test.ts` - who stands on a card and a tile. `scene-cards.test.ts` - own figures. `playwright-tests/theater.spec.js` - the painted figures.
