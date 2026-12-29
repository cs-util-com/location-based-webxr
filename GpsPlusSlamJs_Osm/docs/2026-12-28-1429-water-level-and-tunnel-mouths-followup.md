# What level water, pillars and tunnel mouths leave open (follow-up)

**Status: filed, NOT fixed.** Each point is seen in pictures or follows from the
rule; none stops the rules from working.

- **A hump beside the water stays.** Only posts in the water are levelled
  ([`level-water.ts.md`](../src/mesh/level-water.ts.md)). Where the height data
  holds a bridge's abutment on land, the 12 m between the last land post and the
  first water post become a steep face, and the painted water climbs it: about
  25 m at the south bank of the Douro in Porto.
  - A fix takes a land post right beside the water down when all its other land
    neighbours are far lower. It moves quays, so it has to be measured first.
- **The sea is a raster, not an area** ([`sea.ts.md`](../src/mesh/sea.ts.md)).
  That is enough for paint and levels. Drawing real water surfaces near the
  camera needs polygons: the marks of `seaMask` can be traced, or the coast cut to
  one map cell at a time, where it is complete.
- **Ground that no loaded map cell covers takes the side of the nearest coast.**
  At the outer corners of the seven cells that can be wrong by a few hundred
  metres: a straight strip of land at the horizon off Rio de Janeiro.
- **A street dips under a bridge in truth, here the bridge rises**
  ([`bridge-clearance.ts.md`](../src/mesh/bridge-clearance.ts.md)). A long railway
  viaduct that is level in truth goes up and down over each street, by 4 % at most.
- **A house beside a raised track does not rise with it.** A station hall over a
  lifted track can be cut by it.
- **Great bridges over water stand on nothing** unless the map has their piers or calls
  them a beam bridge or a viaduct ([`bridge-pillars.ts.md`](../src/mesh/bridge-pillars.ts.md)).
  Their arches, towers and cables are not drawn. Over a bay whose far coast lies in
  another map cell a bridge still gets its rows, since the water is not known there.
- **A ramp at a tunnel on flat ground lies on it, it does not go down**
  ([`tunnel-mouths.ts.md`](../src/mesh/tunnel-mouths.ts.md)). A real one needs a
  hole in the terrain.
- **Footpaths under a bridge ask for no room**, so a low footbridge or railway
  bridge can still lie close over a path. Where it has under 2 m its surface is
  open there.
