# light-readouts.ts

## Purpose

The light dialog's two readouts from an RGBA frame: the brightness of the warm
surfaces (buildings, roads and ground as warm as they are), and the frame's mean
chroma, whose difference with and without the heat grid is the heat-ramp
loudness margin.

## Public API

- `litSurfaceLuma(rgba)`: the mean Rec. 709 luma of the warm, low-saturation
  pixels (r ≥ b and chroma below 60), or NaN when there are none.
- `meanChroma(rgba)`: the mean of max minus min over every pixel, or NaN for
  an empty frame.
- Both throw `RangeError` for a buffer that is not a whole number of RGBA
  pixels.

## Invariants & assumptions

- The same measures as the inline `litSurfaceLuma` and `meanChroma` of
  `playwright-tests/scene-3d.spec.js`. Those stay the independent reference; a
  parity e2e holds the dialog's readout to them on the same frame.
- `litSurfaceLuma` sees one frame, so it cannot tell a building from warm
  ground: uncovering dark ground lowers it while the city stays the same. The
  e2e brightness floors therefore do not rest on it: they count only the pixels
  that change when buildings and roads are switched off (`layerPixelLuma` in the
  same spec), so the readout is not comparable with those floors.
- Row order does not matter (both are means), so a `gl.readPixels` buffer
  (bottom row first) can be passed as it is.

## Example

```ts
const lit = litSurfaceLuma(pixels);
const margin = meanChroma(withGrid) - meanChroma(withoutGrid);
```

## Tests

`light-readouts.test.ts`: warm grey pixels only (sky, heat-grid and exactly
chroma-60 pixels excluded, 59 included); NaN with no lit pixel; the chroma
mean over every pixel; the refusals.
