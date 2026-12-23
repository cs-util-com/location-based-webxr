# splat-bounds.ts

## Purpose

The box a page frames a splat with, not stretched by the strays every
trained splat has.

## Public API

- `SplatBounds` - `{ min, max }`, `[x, y, z]` in the splat's own frame,
  metres.
- `BOUNDS_PERCENTILES` - `{ low: 0.01, high: 0.99 }`: the 1st and the 99th
  percentile of the positions, on each axis by itself.
- `splatBounds(positions) -> SplatBounds | null` - null when no position is
  finite.

## Invariants & assumptions

- A position with a coordinate that is not finite is left out whole.
- The percentiles are nearest rank, rounded outwards: each end is a
  position some splat has, and below about 100 splats the box is the whole
  extent.
- The percentiles rest on a drawn package only (three stretches of 27,000
  to 99,000 splats, up to 4 % of them afloat, none far away): 0.5 %, 1 %
  and 2 % at each end change a side by under 7 %, 5 % cuts up to 16 %. A
  trained splat with more than 1 % of its splats far out on one side of one
  axis would need a higher number.
- Positions only: a splat's own size is not added.

## Tests

`splat-bounds.test.ts`: strays far away, positions that are no numbers, no
position, and a property over any positions (inside the full extent, never
inside out, holding the middle share).
