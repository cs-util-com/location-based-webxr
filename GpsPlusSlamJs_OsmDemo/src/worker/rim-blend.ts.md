# `worker/rim-blend.ts`

## Purpose

The rim of the ground beside the globe. With `world=` the city square sits in
a square hole of the globe's terrain, and the ground's edge (its outer part at
zoom 12, every 48 m) and the globe's relief (up to zoom 14) disagree by a few
metres, tens in steep country. This brings the ground's border posts to the
globe's heights and leads the band inside them from the ground's own heights to
those, so the two surfaces meet without a step where both are drawn.

## Public API

- `RIM_BAND_M`: 300 m, the width of the band.
- `rimPoints(near, ring)`: the border posts of the grid that the near square
  with the outer ring becomes, in the scene's frame, known before any height:
  the south row and the north row (west to east), then the west column and the
  east column (south to north). Corners come twice.
- `readRimHeights(provider, frame, near, ring, signal?)`: the provider's
  heights at those points, each lowered by the Earth's curve at its distance
  from the frame's origin, or `undefined` when one is missing or the read
  failed.
- `withRim(field, rim, bandM)`: the field with its rim at those heights and the
  band blended; the field itself without `rim` or when `rim` was read for
  another grid.

## Invariants & assumptions

- **Applied to the held grid itself** (`terrain-loads.ts`), not to the drawn
  ground alone. The ground mesh, the buildings, the roads and the trees all read
  that grid, so they stand on the same blended heights and nothing floats or
  sinks in the band. That was less code than leaving the blend out under each
  of them.
- **Matched where the globe is drawn, not on the height value.** The scene is
  a flat plane that touches the Earth at the frame's origin (the globe's
  anchor), so a post d metres out is drawn d^2/2R above the globe's point of
  the same height (R = 6371 km). A probe through the page's own placement on
  WGS84, at a valley and a city place, measured 2.43 to 2.44 m mid-side, 4.87
  to 4.88 m at the ring's corners and 0.45 m at the near square's edge; d^2/2R
  gives 2.43, 4.87 and 0.45 m. So each globe height is lowered by that before
  the blend. Sideways the flat frame is off by up to 5 m at the corners; one
  post of 48 m does not show it, and it is left as it is.
- **Exact on the rim, untouched a band inside.** A border post takes the
  globe's height; a post `bandM` or more inside keeps its own exactly.
- **No overshoot, no crease.** A post moves by at most the offsets of the rim
  posts it faces. Each side's offset fades out over the band with a smoothstep.
  Near a corner the two sides are weighed by that fade over the square of their
  distance, and a post keeps the product of what each side alone would leave
  it: `1 - (1 - fadeA)(1 - fadeB)` of the weighed offset is its move. With the
  same step s on both sides the slope then changes by at most 6s over the band
  squared per metre, as beside one side. A fade by the nearest side alone has a
  crease on the corner's diagonal, a slope jump of up to 1.5s over the band
  (7.2 % for 14.3 m over 300 m).
- **Only with the outer part.** When the outer heights do not fit and the
  ground ends at 2.4 km, the heights read for the outer rim do not fit that
  grid and nothing is blended. The wall under the edge (`world-globe.ts`) stays
  in every case and hides what is left.
- **The band was chosen on the rim steps of the two demo places**, measured
  between the outer part at zoom 12 and the globe's source at zoom 14 at all
  2132 border posts: in the valley median 0.3 m, 95th percentile 3.4 m, largest
  14.3 m; in the city 0.1, 1.1 and 6.4 m. The steepest slope the blend adds
  beside one side, and at a corner whose two sides step alike, is 1.5 times the
  step over the band:
  - 200 m: up to 10.7 % in the valley, 36 % for a 48 m step in the mountains;
  - 300 m: up to 7.1 %, and 24 % for 48 m;
  - 500 m: up to 4.3 %, and 14 % for 48 m, but it reaches to the line where the
    ground must stay as it is.

  300 m keeps the added slope at 7.1 % in the valley, below what a viewer
  reads as a ramp, and at 24 % for a 48 m step, a steep but walkable grade on
  mountain ground that is steeper itself; it ends 200 m before that line. The
  curve correction adds no step of its own: it is smooth along each side.

- **Steeper where the two sides of a corner differ.** The ground then also
  leads from one side's step to the other's, the steeper the nearer the corner.
  Largest slope times band over step, computed from the formula on a grid of
  0.004 bands, at 0.3, 0.5 and 0.7 bands or more from the corner:
  - one side steps, the other does not: 3.7, 2.5 and 2.0;
  - opposite steps of the same size: 7.3, 4.9 and 3.7. At half a band that is
    23 % for 14.3 m over 300 m.

  Both sides share the corner post, so their steps agree there; opposite steps
  need a rim whose step changes its sign within the band.

## Examples

```ts
const rim = await readRimHeights(provider, frame, near, OUTER_RING);
const field = withRim(withOuterPart(near, OUTER_RING, outer), rim, RIM_BAND_M);
```

## Tests

`rim-blend.test.ts`: the points are the joined grid's border posts; a flat
globe at 100 m is read as 100 m less d^2/2R at every post, asked for at the
posts' own places, and a failed read or one missing or non-finite height gives
nothing; with bands
of 200, 300 and 500 m the rim meets the globe within 0.5 m on all four sides
and every post 500 m inside keeps its height; no post overshoots the offsets it
faces; neighbouring posts move no more apart than a smooth fade allows; with
the same step on all sides the drawn ring bends nowhere more than the
smoothstep; mid-side the fade is the smoothstep's values, and two sides share a
corner by their fades over the squared distances; without
heights, or with heights for another grid, the field itself comes back; shape
and datum stay. `rim-blend.property.test.ts` holds the same promises over any
grid of 3 to 40 posts a side, any heights (steps up to 400 m, of either sign on
the two sides of a corner) and any band from 20 to 600 m: exact on the rim, a
band inside untouched, no post past the offsets it faces, shape and datum kept
and the input unchanged. On flat ground with one step per side (up to 48 m,
either sign), posts 12 to 48 m apart and a band of 7 to 15 posts, it bounds the
bend at every inner post and the difference between neighbours by what the
smoothstep and the two sides' shares allow. Below 6 posts a band a straight
fade bends no more than the smoothstep, so the bound tells nothing there;
opposite bands that meet are left out. `terrain-loads.test.ts` covers the wiring beside the
globe.

A mutation pass over this file leaves only mutants that cannot change a result:

- **The skip of posts outside the band** (`if (false) continue`, and
  `linesInBand` with `<=`, with `true` or with `line + from`): it saves work;
  such a post's move is 0 anyway.
- **`move !== 0` always true:** adding 0 writes the same height.
- **`distanceM > bandM`:** at exactly the band the fade is 0, so the side has no
  weight and takes nothing.
- **`weights === 0` never true:** a post that is not skipped has a side within
  the band, so its weights are above 0.
- **`row <= field.side`:** the extra row lies past the end of the typed array,
  which ignores the write.
- **`height === undefined` never true:** `Number.isFinite(undefined)` is false
  too; the check narrows the type.
- **`.catch` giving a string:** not a finite number, so still `undefined`.
