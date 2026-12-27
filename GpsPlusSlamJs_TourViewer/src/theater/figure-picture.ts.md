# figure-picture.ts

## Purpose

What can be made of a figure's picture without knowing the figure: its back, and its outline.

## Public API

- `paintBackOver(pixels)` - carries the colours next to the outline on across the inside, in place. The outline stays.
- `mirror(pixels)` - the other way round, in place.
- `outlineOf(pixels, within?) -> (y) -> { mid, half }` - the middle and the half width of the figure around row `y`, in pixels from the picture's middle. `within(y)` gives the columns that count; all unless given.
- `runsOf(pixels)` - every opaque stretch of every row, from the top.
- None throws. A row without the figure has the half width 0.

## Invariants & assumptions

- A pixel belongs to the figure when it is more solid than clear.
- Nearby rows count as one: the points of a crown are one shape to the warp, and a line or a cuff that only a few rows have makes no stripe across the back.
- Only what lies over or under a row has a say in its colour: a torch beside the head does not colour the hair.
- The painted-over back is a stand-in for a drawn one: hair and robe keep their colours, the face is gone.

## Example

```ts
const pixels = context.getImageData(0, 0, width, height);
const outlineAt = outlineOf(pixels);
paintBackOver(pixels);
```

## Tests

- `figure-picture.test.ts` - small pictures made in the test: the outline, empty rows, a figure beside the middle, a back without a face without stripes and without the colour of a torch.
