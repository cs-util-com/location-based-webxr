# `worker/edge-markers.ts`

## Purpose

Which map cell knows a marker at the edge of another cell best. What stands around a
bench decides which way it faces and where a bin beside it stands, up to
`LAYOUT_REACH_M` (`osm-h3`, 25 m) away, and a cell's data ends at its box. The first cell
that has the object draws it, and which one is first hangs on where the user stands.

## Public API

- `knowsBetter(box, earlier, place) -> boolean`: whether `box` reaches further beyond
  `place` than every box of `earlier`. True without earlier ones. No error modes.

## Invariants & assumptions

- Only the nearest side counts, and no more than `LAYOUT_REACH_M`: a cell with that much
  around the object lacks nothing, so no other one knows it better.
- **One answer for every order.** Each cell in the order sends the marker again only when
  it knows better than all before it (`settledPoi`, `protocol.ts`), and the page takes the
  last one of the cells it still holds (`city-parts.ts`). That is the cell with the widest margin of all that hold the
  object, or one with the full margin, which gives the same.
- No earlier cell is built again for it. Until the better cell has arrived the marker
  stands as the first one knows it, and turns once.
- At the outer edge of all loaded cells there is no better one.

## Tests

`edge-markers.test.ts`: the nearest side counts, the cap, and a bench, a bin and a
fountain cut by a cell's edge: the same in whatever order the cells are built, and as in
one build of everything.
