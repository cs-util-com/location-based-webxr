# joined-splat.ts

## Purpose

The splats of several pieces of a walk as one splat file (PLY), for an editor.

## Public API

- `joinSplats(parts, line) -> ArrayBuffer` - `parts` are the pieces' PLYs with the metres they
  were made over, `line` the walked line of the recording. Throws for a file that is no
  splat PLY, and where the files do not hold the same numbers for a splat (another colour
  degree).

Example: `joinSplats([{ fromM: 0, toM: 90, ply: a }, { fromM: 90, toM: 175, ply: b }], line)`.

## Invariants & assumptions

- **One frame:** all pieces of a recording are in the recording's own frame. Corrected
  positions move each piece by centimetres of its own, so a seam can be off by as much.
- **Why not all of each:** a piece also trains on photos past its ends and keeps the far
  background, so neighbours hold the same things, one of them from far away. A viewer shows
  the piece one stands in; an editor shows all at once, and the poor copy would lie in the
  good one.
- **Which piece keeps a splat:** the one with the nearest place on the walked line that looked
  at it, about one place a metre. It is `createOwnership` (`../splat-trainer/splat-ownership.ts`)
  without its rule for revisits, which gives a spot to the first pass within 40 m. The line
  knows no walls: a second floor, the way back and what follows a jump of the tracking would
  go to a piece that never had them in a photo, and be holes. How the phone was held the line does not say, so 35 degrees to each side count as
  seen. A place nobody looked at goes to the nearest one.
- **Everything is there once:** the piece follows from the place alone, by cubes of 1 m.
- Without a place on the line for every piece nothing is left out.
- 35 degrees and 1 m were picked, not swept: no joined walk was compared by eye. A narrower
  view leaves more to the nearest place; larger cubes make the seams coarser.
- 4 pieces of 250,000 splats (62 MB each) became 195 MB in 11 s on a computer, with places
  drawn at random, which is harder than a real scene. It runs in a worker (`spz-spawn.ts`).

## Tests

`joined-splat.test.ts`: each thing from the piece that saw it best, what nobody looked at, no
line, other numbers, another floor and a walk that jumped, and a property: everything exactly once.
