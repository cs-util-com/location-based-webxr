# Roofs at the edge of a map cell, and long bridge pieces (follow-up)

**Status: filed, NOT fixed.**

- **A house that two map cells hold can get another roof from each.** The mapped roofs
  around it decide whether its invented roof is sloped (200 m, then 600 m,
  [`roofscape-rules.ts.md`](../src/mesh/roofscape-rules.ts.md)) and which colour it has
  ([`roof-colours-nearby.ts.md`](../src/mesh/roof-colours-nearby.ts.md)). Each cell is
  built from its own houses alone, and the first in the drawing order, which follows
  the user, draws the house.
  - Of the houses that both cells hold the shape differs for 20 of 151 and 11 of 647
    (Munich, two neighbours) and for 17 of 133 and 23 of 807 (Vienna); the kind of
    colour for 54 and 19 in Munich and none in Vienna.
  - A fix hands the mapped roofs of the held neighbours to the builder as evidence, as
    the streets under bridges are handed over. It is no small one: a cell that arrives
    then changes the evidence of its neighbours, so either they are all built again
    or the first answer has to be kept per house. That is a choice between more
    builds on a phone and an answer that depends on the order of loading.
- **A bridge piece that crosses a street rises by the full height at both ends**
  ([`bridge-clearance.ts.md`](../src/mesh/bridge-clearance.ts.md)), also where the
  street crosses close to one end.
  - Pieces lifted by more than 1 m with over 4 m more air than they need: Tokyo 23,
    Cologne 17, Sydney 10, Porto 1, eight other cities none. Most lie high already, so
    it hardly shows.
  - A fix needs a point of the deck above the street: a deck is straight between its
    mapped points, and with both ends lower it would sag onto the street. The point
    has to be known to every builder that asks for the deck's height.
