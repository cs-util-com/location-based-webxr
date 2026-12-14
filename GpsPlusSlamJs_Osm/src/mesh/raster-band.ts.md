# `raster-band.ts`

## Purpose

Thick lines in a byte raster. The ground tint outlines its farmland and
meadow polygons with it; hedges and tree rows can be drawn the same way.

## Public API

- `ByteRaster`: `{data, width, height, texelM, originX, originY}`, row 0 at
  the south edge, origin the south-west corner of texel 0 in ENU metres.
- `fillSegmentBand(raster, a, b, halfWidthM, value)`: paints `value` into
  every texel whose centre is in the band of segment a-b. A segment of
  length 0 or a half width not above 0 paints nothing.
- `fillPolylineBand(raster, points, closed, halfWidthM, value)`: the band of
  every segment, and of the closing one when `closed` (3 points or more).

## Invariants and assumptions

- **The band, exactly**: with t along the segment and s across it, a centre
  is in when `-w <= t < L + w` and `-w <= s < w`. A rectangle with square
  caps, half-open on the far side, so the bands of a polyline overlap at
  every vertex and a corner shows no notch.
- **Exact at texel centres**: each row's candidate columns come from the
  band's x interval on that row, widened by a column each side, and every
  candidate is tested against the predicate above. No scanline rounding
  decides a texel.
- Paints only inside the raster; a band reaching past it is clipped.
- A band narrower than a texel can miss centres and break into dashes; the
  caller picks a width of at least one texel (`ground-tint.ts` does).

## Tests

- `raster-band.test.ts`: a one-texel band along a row (its caps), a
  connected diagonal, clipping at the raster's edge, a point or a zero width
  painting nothing, a closed ring with full corners.
- `raster-band.property.test.ts`: on random segments and widths every texel
  equals an independent evaluation of the predicate.
