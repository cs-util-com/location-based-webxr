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
