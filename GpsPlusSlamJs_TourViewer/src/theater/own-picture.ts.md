# own-picture.ts

## Purpose

The picture file of an own figure: made of what somebody chose, and read again to be drawn. It has one picture or the three of its mouth, and its back where that was drawn, side by side.

## Public API

- `readFigure(file, figure) -> Promise<FigureSheet["pictures"]>` - `figure` says how many pictures the file has. Rejects
  - for a file that is not the picture of `figure` (`whyNoPicture` in `picture-file.ts`), before anything of it is decoded;
  - for one that is broken further on;
  - for one in which nobody is: there would be no outline to draw a figure from.

- `makePicture({ picture } | { frames, bottom? }) -> Promise<{ file, look, sure }>` - the file for a new figure, made of a picture with one figure in it or of what the library has of a saved character (`SavedPictures`).
  - `look` - what the play says of it: crown, neck, whether it has mouths and a back. `sure` - how the neck was found.
  - Rejects with words to show: it cannot be opened, is too large, or nobody is in it.

## Invariants & assumptions

- **What is made is what is read.** The air around the figure is cut off, as `planSheet` in `library-sheet.ts` says, for a figure is as tall as its whole picture.
- One picture is made smaller to at most 1024 dots either way (`MOST_DOTS`), in its shape, never larger. The head is looked for in one of at most twice that.
- A picture of more than 4096 x 4096 dots is refused before it is decoded, as in the character maker.
- **Nothing is cut out of its background here.** A picture without transparent parts becomes a figure in the shape of the whole picture.
- How much is stored, measured with the built-in figures as a sheet of 2048 x 1024 dots: 0.2 MB in flat colours, 1.2 MB (of a sheet of 1.6) with soft brush strokes over them, up to 2.0 MB (of 2.8) with a strong grain. With one picture it is a third of that.

- The pictures in the file are of one width, from left to right at rest, half open, wide open, from behind, with nothing between them. That is how `makePicture` writes them.
- **The back is cut as the front is,** with the same middle, so that nobody steps aside or grows in turning round. Crown and neck are those of the front (`theater-figure.ts` says why).
- What lies in the file was cut and measured when it was written. Nothing is looked for here again but whether somebody is in the first picture.

## Example

```ts
const { idle } = await readFigure(file, figure); // rejects: draw the outline
```

## Tests

- `own-picture.test.ts` - one picture and three, in which order, a file that is refused undecoded, one that breaks, an empty one; what is made of a picture and of saved frames, read again: the air, the neck, the order of the mouths, a large one, a raised torch, the words; a back as large as the front, one that was left out.
