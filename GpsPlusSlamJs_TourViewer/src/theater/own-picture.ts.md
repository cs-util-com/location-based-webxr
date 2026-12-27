# own-picture.ts

## Purpose

The pictures of an own figure, out of its file: one, or the three of its mouth side by side.

## Public API

- `readFigure(file, figure) -> Promise<FigureSheet["pictures"]>` - `figure` says how many pictures the file has. Rejects
  - for a file that is not the picture of `figure` (`whyNoPicture` in `picture-file.ts`), before anything of it is decoded;
  - for one that is broken further on;
  - for one in which nobody is: there would be no outline to draw a figure from.

## Invariants & assumptions

- The pictures in the file are of one width, from left to right at rest, half open, wide open, with nothing between them. That is how `add-actor.ts` writes them.
- What lies in the file was cut and measured when it was written. Nothing is looked for here again but whether somebody is in the first picture.

## Example

```ts
const { idle } = await readFigure(file, figure); // rejects: draw the outline
```

## Tests

- `own-picture.test.ts` - one picture and three, in which order, a file that is refused undecoded, one that breaks, an empty one.
