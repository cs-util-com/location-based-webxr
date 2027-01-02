# `street-layout.ts`

## Purpose

How the width of a street is shared out: the lanes that are driven in and the strips where cars stand. One answer for both, so a parked car is never in the way of one that drives.

## Public API

- `streetLayout(tags, left) -> StreetLayout | undefined`: undefined for what cars do not drive on. `lanes` is empty where two cars could not pass each other. Metres across are to the right of the way as it is drawn.
- `isDriven(tags)`, `wayDirection(tags)` (1 along the way, -1 against it, 0 both).

Values that are no numbers (`lanes=two`) count as absent; nothing throws.

## Invariants & assumptions

- **Mapped parking is never contradicted:** `parking:left|right|both`, their `orientation`, and the older `parking:lane:*`. `no` means no car there.
- **A guess** (`isGuess`) is made where the map says nothing, in streets of at most three lanes, without cycle lanes, not on bridges. `parked-cars.ts` fills it in dense towns only.
- Lanes lie inside the width the road is drawn with (`roadWidthM`). Where a row takes too much of it, cars stand with two wheels on the pavement, as they do; where even that is not enough, a guessed row goes.
- How many cars a class of road has and how fast they go are values to look right at a glance, not counts.

## Tests

`street-layout.test.ts`: sides and order of lanes, one-way streets, mapped and guessed parking, and for any tags: lanes inside the road, none over another or over a row.
