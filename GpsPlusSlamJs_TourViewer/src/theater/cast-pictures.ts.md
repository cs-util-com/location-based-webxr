# cast-pictures.ts

## Purpose

What the cast page asks of the pictures that somebody chooses, on the canvases of the browser: a figure of a picture, what is behind it, and the picture without that. A test of the page puts others in their place (`theater-device.ts`).

## Public API

- `castPictures: CastPictures`
  - `make(source) -> Promise<MadePicture>` - `makePicture` of `own-picture.ts`.
  - `ofSheet(file, { signal, onFound }) -> Promise<{ made, poses } | null>` - `figureOfSheet` of `sheet-figure.ts` with the real Worker: the figure of a picture that is surely a sheet of poses.
  - `behind(file) -> Promise<"none" | "plain" | "busy">` - for the file of a figure with one picture.
  - `withoutBehind(file) -> Promise<Blob>` - a PNG without the even colour.
  - `make` and `withoutBehind` reject with words to show; `behind` rejects when the file cannot be read, `ofSheet` when the page cannot cut.

## Invariants & assumptions

- The slow ones wait for a moment first, so that the page can show that it works.
- The rules are in `picture-background.ts`, `own-picture.ts` and `sheet-figure.ts`; here is only what needs a browser.

## Example

```ts
if ((await castPictures.behind(file)) === "plain") offerToCut();
```

## Tests

- `playwright-tests/theater-cast.spec.js` - a picture with a white wall, on real canvases, and a sheet of poses through the real Worker.
