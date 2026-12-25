# scene-picture.ts

## Purpose

A scene as a small picture: who plays, as they would stand in the room, and below when each of them does. For the card and the tiles of the start page.

## Public API

- `createPictures(pictureOf) -> ShowPicture` - gives an image its character. Each character is asked for once.
- `drawScene(doc, play, show) -> HTMLElement[]` - the stage and the strip below it; nothing for `null`, and no strip when nobody has a take.
- None throws.

## Invariants & assumptions

- The figures are the painted ones of AR (`theater-device.ts`), no picture files.
- A picture that does not come leaves the spot on the floor, which has the colour of the lane.
- Lanes have the colours of the strip in AR (`laneColour`).
- The sizes are the variables `--stage` and `--played` of whatever it stands in (`theater.css`).
- For a screen reader the stage is one image with the names; the strip is hidden from it.

## Example

```ts
const show = createPictures(device.pictureOf);
card.replaceChildren(...drawScene(document, view.card.play, show));
```

## Tests

- `theater-page.test.ts` - who stands on a card and a tile. `playwright-tests/theater.spec.js` - the painted figures.
