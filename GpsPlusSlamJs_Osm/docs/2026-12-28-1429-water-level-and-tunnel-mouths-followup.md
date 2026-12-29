# What level water, pillars and tunnel mouths leave open (follow-up)

**Status: filed; the first two points are done.** Each point is seen in pictures or follows from the
rule; none stops the rules from working.

- **The hump beside the water is gone** where it is a bridge's: the foot of a
  bridge right beside the water is cut off the bank
  ([`level-water.ts.md`](../src/mesh/level-water.ts.md) has the measurement). The
  rule first thought of, a post far over all its other land neighbours, met 2 posts at
  Porto by 5 m, since a bridge goes on over land. The ridge behind the bank stays.
- **The sea has a surface now**: it is cut to one square of the height grid at a
  time ([`water-surface.ts.md`](../src/mesh/water-surface.ts.md)).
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
