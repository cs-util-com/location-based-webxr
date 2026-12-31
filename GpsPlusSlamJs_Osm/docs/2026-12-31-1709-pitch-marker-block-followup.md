# Follow-up: a pitch mapped as a point is drawn as a thick block

A node with `leisure=pitch` gets the marker model of `poi-variants-m.ts`: a football field
with two goals on a slab. At its drawn size the slab is 5.8 m long, 4.0 m wide and 1.38 m
thick. It stands level on the one ground height under its middle, so on a slope of 20 %
its low side is about 2 m high.

- **Not the areas.** A pitch mapped by its outline is painted into the ground and drawn as
  a surface without sides.
- **Most of these points are no fields.** In the map of one large city 60 of 83 such nodes
  are table tennis tables (`sport=table_tennis`), 5 basketball, 4 chess.

Two steps, each a decision about the look:

1. **Sink the slab**, so that about 0.2 m of it shows. Small: a lower base for this one kind
   where the marker gets its height. On a slope the ground then covers part of the field on
   the high side, and the goals end 1.2 m over the ground instead of 2.4 m.
2. **Draw what the tag `sport` says:** a table for table tennis, a board for chess. Needs one
   or two new models.
