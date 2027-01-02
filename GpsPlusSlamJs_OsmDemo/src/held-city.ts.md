# `held-city.ts`

## Purpose

What the page holds of the city, and how a worker reply changes it: one part
per map cell, one for the pedestrian squares over the cells' edges, the region
slabs, the below-surface outlines and the ground paint. Plain data in and out; `city-parts.ts` draws it.

## Public API

- `HeldCity` - `parts`, `cells` and `owed` of the last reply, `slabs`,
  `underground`, `ground`, `squares`, `openWater` (the exact water, until another comes), and `trouble` (the cells that could not be built,
  the paint, the squares, the water, a question without an answer). Immutable.
- `EMPTY_CITY` - nothing held: boot, and a jump to another place.
- `applyCityUpdate(held, update)` - the city after a reply about its parts.
- `drawnKeys(held)` - the keys a request carries, so the worker sees what the
  page draws.
- `partShift(built, now)` - metres to add to something built at `built`.
- `placedCity(held, now)` - every part, the squares as one more, and the slabs with their shifts, and
  whether the part's cell is still one of the city's.
- `inFrame(held, frameOrigin)` - the city with its ground paint moved into that
  frame; the same object when nothing moved.
- `wholeCityPart(held)` - one of the counted parts once nothing is owed: all of
  them carry the same choices then, so the switches that rebuild the city end on
  it. `undefined` while a cell is owed, or with no cell built.
- `sameDrawing(a, b)` - whether a reply changed nothing that is drawn.
- `fallbackBuildingsOf(held)` - the sum over the cells still held.
- `withoutTrouble(held)` - the trouble forgotten, at the start of a refresh's
  reply, because a refresh tries everything again.
- `withoutAnswer(held)` - the call for the next cell failed.
- `cityTroubleNote(held)` - the trouble as text for the status line, empty
  without any. It names the cells that could not be built.

## Invariants & assumptions

- **An old part stays until it is replaced.** The same cell's new part
  replaces it. The part of a cell that left goes once nothing is owed, because
  the hole it would leave is filled by then.
- **Houses can come before the rest of their cell** (`restIsDue`). The rest
  names their key in `housesAhead` and has no buildings; the page puts its own
  list in, the same object, so nothing is uploaded twice. Without exactly those
  houses the rest is not taken, and the cell's key asks for a whole build.
- The squares belong to no cell, so no reply drops them: they stay until others
  come, also empty ones.
- **A failed cell can still be in view.** The worker leaves it out of the
  build order so neighbours can draw shared features. Finishing those builds
  fills no gap in the cell's own coverage. Keep its last part, even with zero
  owed, until a replacement arrives or the cell leaves and the city settles.
  Shared features can overlap in the meantime. The old part contributes
  neither to counts nor to the choice reported by `wholeCityPart`.
  Each reply lists such cells in `failedCells`, so the drawing and the note in
  the status line hold even if the reply that told of the failure was lost. The
  note stays until the part comes or a refresh starts anew.
- The paint carries its place inside its data, so `inFrame` rewrites it where a
  part only gets a shift. A new object there is a new texture on the GPU, which
  is why an unmoved one is handed back.
- A shift is the part's frame and reference height against the present ones.
  Sideways it is read at the present frame's origin. Without terrain data on
  either side nothing moves up or down.
- The geometry is `Float32Array` data, which the store cannot hold, so this
  state lives beside it. `owed`, `cells` and `trouble` stay with it: they say
  what these buffers lack, one reply changes both, and a second copy in the
  store could name a part as drawn before it is. The status line and the ring's
  state are told again after every reply.

## Examples

```ts
city = applyCityUpdate(city, reply.city);
view.render(placedCity(city, { frameOrigin, referenceHeightM }), tint);
```

## Tests

`held-city.test.ts`: replacing, leaving and failed cells, houses ahead of their
cell, the keys, the shifts
with and without terrain data, the paint in a moved frame, the notes about what
failed and when each goes, `sameDrawing`, when a part speaks for the whole city, and the counted cells.

`worker/city-builder.property.test.ts` checks continuity through a failed
height rebuild and repair. `worker/city-builder.test.ts` covers a lost failure
reply and replacement on refresh.
