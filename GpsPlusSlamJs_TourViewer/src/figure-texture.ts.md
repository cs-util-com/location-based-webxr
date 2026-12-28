# figure-texture.ts

## Purpose

A cut-out figure as a texture whose soft edge keeps the figure's colours, so that hair and fur blend with what is behind them without a dark fringe.

## Public API

- `figureTexture(canvas, { anisotropy? }) -> Texture` - with mipmaps, for a material with `transparent: true`. The caller disposes it. Throws when the canvas has no 2D context or may not be read.
- `bleedColours(pixels)` - changes `pixels` in place: each pixel with an alpha under 48 of 255 takes the colour of the nearest usable one in its row, an empty row that of the nearest row with one. No alpha changes. A picture without a usable pixel stays as it is.

## Invariants & assumptions

- The texture is made from `ImageData` and not from the canvas: a canvas stores colours multiplied by alpha and forgets those of clear pixels.
- "Nearest in the row" is not the nearest in the plane. It is enough, as only pixels next to the figure are ever mixed with it at a weight one sees.
- It reads and walks all pixels of the picture, so it is called ahead and never in a frame.

## Example

```ts
const map = figureTexture(paintFigure(picture).front, { anisotropy: 8 });
new MeshBasicMaterial({ map, transparent: true });
```

## Tests

- `figure-texture.property.test.ts` - in any picture, each colour comes from the nearest row with one and there from the nearest pixel.
- `figure-texture.test.ts` - the colour of clear and nearly clear pixels, empty rows, an empty picture, that alpha stays, and that the texture is made from the filled pixels.
