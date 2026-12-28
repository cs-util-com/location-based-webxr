# Pavements thin out at the edge of a map cell

Status: open. Found while the pavements of whole cities were measured.

- **What happens.** A street without a `sidewalk` tag has a pavement only in a dense
  town, and how dense it is there is asked of the houses of the street's own map cell
  (`mesh/pavements.ts`, `surroundingsOf`). Near the cell's edge the houses beyond it are
  missing, the town seems less dense, and the pavement ends early. The paint of the
  ground asks the houses of all cells, so the two disagree there.
- **How much.** Share of the pavement that is missing: New York 2.1 %, San Francisco
  1.5 %, Cologne 0.4 %, Paris 0.3 %. In New York 27 streets within 1.5 km of the start
  lose more than 50 m2 each.
- **Possible fix.** Hand the houses of the neighbours to `buildPavements`, as the
  streets under a bridge are handed over (`streetsBeyond`).
- **Why it is not done.** A cell would be built again when a neighbour arrives, which
  costs seconds in a dense city. A small list of footprint shares per cell instead of
  the houses, kept in the build key, may be cheap enough. Not tried.
