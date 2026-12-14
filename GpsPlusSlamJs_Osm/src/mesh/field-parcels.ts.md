# `field-parcels.ts`

## Purpose

How the ground tint paints farmland and meadows: each farmland polygon is
cut into strips and parcels in its own frame, each parcel takes one of a
scheme's field tones, each meadow polygon takes one meadow tone, and a scheme
that names no tones of its own derives them from its farmland and meadow
colours. `ground-tint.ts` paints with it; the map look prototype
(`GpsPlusSlamJs_TourViewer/public/prototypes/map-look-a/`) is the look it
ports, with its strip and parcel sizes.

## Public API

- `FIELD_TONE_COUNT` (10), `MEADOW_TONE_COUNT` (4): fixed tone counts, so
  every look of one build indexes the same raster bytes.
- `parcelLayout(key, index, outer, window, axisEdge?) -> ParcelLayout |
undefined`: the cut of polygon `index` of the farmland feature `key`.
  `outer` is the polygon's outer ring in ENU metres, `window` the ENU
  corners of the build window, `axisEdge` the edge of `outer` the cut runs
  along (default `longestEdgeIndex(outer)`; `ground-tint.ts` picks it in a
  frame of the field's own, so the build frame's scale cannot turn it).
  Undefined for a ring under 3 points or one whose frame range misses
  the window.
- `ParcelLayout`: the frame (anchor `ax, ay`, unit axis `ux, uy`) and flat
  tables: `stripEdges` in u, `parcelStart` per strip, `parcelEdges` in v,
  `tones` per parcel.
- `parcelAt(layout, x, y, halfWidthM) -> ParcelHit`: the strip, parcel and
  tone at an ENU point, and `onEdge`, whether it lies in the band
  `[edge - halfWidthM, edge + halfWidthM)` of one of its strip's or parcel's
  edges. A point beyond the tabled range takes the nearest piece, and is on
  an edge only inside that edge's band (both bounds are tested).
- `longestEdgeIndex(ring) -> number`: the edge (vertex i to i + 1) the cut
  runs along: the first whose squared length is within 1e-9 of the longest,
  so rounding cannot move the pick between two equal edges.
- `paintParcelSpan(classes, rowStart, c0, c1, originX, y, texelM, layout,
toneBase, boundary, halfWidthM)`: paints columns `c0..c1` of one raster
  row, each texel `boundary` on an edge band and `toneBase + tone` otherwise.
- `meadowTone(key, index)`: the one tone index, 0..3, of a meadow polygon.
- `deriveFieldTones(farmland)`, `deriveMeadowTones(meadow)`,
  `deriveFieldBoundary(farmland)`: default tones from one colour (below).

## Invariants and assumptions

- **The cut is the field's own.** Anchor at the outer ring's first vertex,
  u along its longest edge (the first within 1e-9 of the longest, so equal
  sides do not swap by rounding when the frame moves), v = the left normal. Strip
  widths 30-120 m across u, parcel lengths 120-440 m along v, tones: each a
  fmix32 hash of (the seed of `key#index`, strip, parcel, a salt per
  quantity). Strips are counted outward from the anchor both ways, and
  each strip's parcels outward from its own hashed phase (0-440 m), so the
  parcel ends of neighbouring strips are staggered and no parcel edge runs
  straight across the field. The window only decides how many pieces are
  tabled, never where an edge falls: the same field cuts the same way in
  every window, frame and device.
- **`paintParcelSpan` equals `parcelAt` at every texel centre, to the bit**:
  each centre is projected exactly as `parcelAt` projects it (not summed
  along the row), and the strip and parcel found are kept only while u and
  v stay inside them. Nothing is allocated per texel.
- **Parcel edges are a band test in the field's frame, not drawn lines**: a
  texel is an edge texel when its centre is within the half width of its
  own strip's or parcel's sides. A drawn polyline per edge would also paint
  over the neighbouring field where the cut runs past the polygon; the band
  test can only paint inside the polygon being filled.
- **Derived tones change CIELAB lightness only**, hue and chroma kept:
  fields over +-6 L* in 10 even steps, meadows over +-4 L* in 4, the
  boundary 9 L* below the farmland. So a scheme's parcels read as its own
  farmland, and every derived default keeps the chroma cap of the default
  land use (under 45).
- The tones are drawn uniformly: over 400 layouts each field tone holds its
  tenth within 0.015, over 8000 meadows each meadow tone its quarter within
  0.02 (tested).

## Sweeps

- **Tone counts.** 10 field tones are the prototype's palette; with n
  tones, neighbouring parcels share a tone with chance 1/n and are then told
  apart only by their edge (10 percent at 10 tones, 25 at 4). What would
  reverse it: a look that wants calmer fields (fewer, closer tones) can
  repeat tones within the fixed 10.
- **Sizes.** 30-120 m strips by 120-440 m parcels are the prototype's;
  at the demo's 2.34 m texel the narrowest strip is about 13 texels, so a
  strip never collapses into its own edge band.

## Examples

```ts
const layout = parcelLayout("way/42", 0, outerRing, windowCorners);
if (layout) {
  const hit = parcelAt(layout, x, y, texelM / 2);
  const value = hit.onEdge ? boundaryValue : toneBase + hit.tone;
}
```

## Tests

- `field-parcels.test.ts`: strips of a rectangle, parcel edges staggered
  (no edge shared by every strip, an irregular field included), a field turned 30
  degrees, the cut independent of the window, the undefined cases, key and
  index change the cut, tone uniformity (fields and meadows), the span
  painter against `parcelAt` on a row, the edge band marking exactly the
  points within the half width, the derived tones (lightness only, under
  the chroma cap; the boundary 9 L* darker).
- `field-parcels.property.test.ts`: on random rings, keys and rows the span
  painter equals `parcelAt` at every centre; strips and parcels are
  contiguous and of the look's sizes.
