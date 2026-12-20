# Geometry checks

- For ray crossings, compute the fraction along the edge before scaling
  the horizontal span. A subnormal height can round the product enough to
  move a crossing past a probe well clear of the edge.
- Test raster outlines with the polygon entirely outside the window.
  Rejecting a parcel fill says nothing about whether the stroke reaches
  the outermost row of texel centres.
