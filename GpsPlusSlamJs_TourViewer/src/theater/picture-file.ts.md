# picture-file.ts

## Purpose

What the picture file of an own figure may be. The import asks it before it writes one, and the page before it decodes one.

## Public API

- `whyNoPicture(file, figure) -> Promise<string | null>` - why the file is not the picture of the figure, in a few words for the log; `null` when nothing speaks against it. Never rejects: a file that cannot be read is no PNG.
- `picturesIn(figure) -> number` - how many pictures lie side by side in its file, 1 to 4: at rest, with mouths half open and wide open, with a back that.
- `MOST_DOTS`, `LARGEST_PICTURE` - the limits.

## Invariants & assumptions

- **Only the first bytes are read.** They say the kind and the size in dots, and a picture is decoded into four bytes for each dot whatever the file weighs. `null` does not say that the file can be decoded.
- The file is a PNG, the only kind this page writes: it keeps the edge of a cut figure clean, and every phone reads it.
- One picture has at most 1024 dots either way. The built-in figures have 512 x 1024. A phone that stands two metres from a figure of its own height shows it with about as many.
- 17 MiB hold four pictures of 1024 x 1024 of which nothing can be packed, so no file that this page writes is refused. A drawn one has a tenth of that or less.
- The width is that of one picture times their number. A file with another width would be cut through a figure.

## Example

```ts
const why = await whyNoPicture(file, figure);
if (why !== null) log.add("value left out", { where: why });
```

## Tests

- `picture-file.test.ts` - each limit at its edge, other kinds of pictures, and files that are none.
