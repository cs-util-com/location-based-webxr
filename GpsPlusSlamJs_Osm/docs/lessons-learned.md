# Lessons learned

## Geometry checks

- For ray crossings, compute the fraction along the edge before scaling
  the horizontal span. A subnormal height can round the product enough to
  move a crossing past a probe well clear of the edge.
- Test raster outlines with the polygon entirely outside the window.
  Rejecting a parcel fill says nothing about whether the stroke reaches
  the outermost row of texel centres.

## Forest timing

Test first draws with a mix of drawable and pending tiles. A missing fetch
cell can leave a gap indefinitely, and the layer can reach `ready` even
when no tile was drawn. Use a clock that advances between draws to tell
the first tile apart from the last.

## Answers that have to be the same everywhere

- A cell rating is a product, and its last bit depends on the order in which
  the features came. Remove the last bits before rounding or comparing it, and
  multiply in a fixed order as well: every rounding has a limit where the last
  bit still decides.
- Ask for no more map than an answer needs. The boxes around hexagon tiles overlap
  on about a third of the ground, the hexagons do not: who goes by the boxes waits
  for a second tile there.
- Do not let a test grid put points exactly on a limit. The way through
  latitude and longitude changes the last bit, so the point falls on either
  side, and every random choice after it differs.
- To compare loading orders, check that some answers came before the last tile.
  When the last tile is one that everything needs, no early answer is tested.
- Clip to a box that follows from the thing itself, not from the request it came
  with. An area whose holes fill it whole in a small box is dropped there and
  kept in a larger one.
- The lowest and the highest longitude of a cell on 180 degrees span nearly the
  whole world. What they leave out is not the cell either, only the gap between
  the two corners nearest the line. Add 360 to the negative longitudes first,
  then take the box.
- The box of a cell with a pole in it goes all the way round, and ends at the pole
  and not at the corner nearest to it. Turning it like the others cuts out a part
  of it.
- To check which tiles a rating waits for, walk the whole border of a tile. Points
  picked near 180 degrees or near a pole miss the far side of it.
