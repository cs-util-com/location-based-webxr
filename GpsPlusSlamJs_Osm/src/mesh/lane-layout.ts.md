# `lane-layout.ts`

## Purpose

Which lanes lie across a road, from left to right, out of its tags.

## Public API

- `laneLayout(tags, widthM, habits) -> LaneLayout | undefined`: undefined where the
  road has no lines or its lanes are not certain.
  - `lanes`: each with `left` and `right` edge (metres from the middle, positive to
    the left of the way the road is drawn), `use` (`car`, `bus`, `cycle`), `way` (1 as
    drawn, -1 against, 0 both), `turns`, `colour`, `isSoft` (cars may cross its line).
  - `isOneWay`, `isSplitKnown`: false where the map leaves open which lane goes which way.
- `oneWayOf(tags) -> 1 | -1 | 0`, `isPainted(tags)`.

## Invariants & assumptions

- **Only certain lanes:** a whole `lanes` of 1 to 12 on motorway to tertiary. Without
  one: two on trunk, primary and secondary roads driven both ways, and on a one-way
  motorway or trunk road. Smaller streets only with `lane_markings=yes` or a cycle lane.
- No paint with `lane_markings=no` or on setts, gravel, earth and the like.
- **Lists are read as the driver sees them,** from their left. One with an entry for the
  cycle lane too loses that entry; any other length is ignored.
- Bus lanes: from `bus:lanes` or `psv:lanes`, else at the kerb from `lanes:bus`,
  `lanes:psv` or `busway=lane`.
- `lanes` does not count cycle lanes, and the drawn road is no wider for them: each
  takes 1.5 m of it, at most a fifth. The lanes share the rest equally.
- A cycle lane has its mapped `surface:colour`, else the colour of the country.

## Tests

`lane-layout.test.ts`: sides, certain lanes, splits, turn lists, bus and cycle lanes,
colours. `lane-layout.property.test.ts`: any tags fill the road from edge to edge.
