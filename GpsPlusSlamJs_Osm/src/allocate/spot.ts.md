# `allocate/spot.ts`

## Purpose

Where a kind would stand in a field. The answer follows from the field alone:
its small cells, their ratings and slopes, and the row of random numbers. Other
places never move a spot.

## Public API

- `flatFieldOf(grid, field): FlatField`: the field in metres around its
  middle, shared by all kinds.
- `unknownCells(field, kind, facts)`: the small cells without a rating, and
  those without a slope when the kind has a `maxSlopePercent`.
- `spotIn(field, kind, facts, shape, row): Spot | null | undefined`: the spot,
  `null` when none of the tries fits, or `undefined` when `facts.houses` did not
  know a house that was asked for. Ask `unknownCells` first: a cell nobody knows
  counts as forbidden here.
- `hundredthsOf(rating)`: a rating in whole hundredths.
- `GroundFacts`: what the app answers per small cell. `undefined` always means
  "not known yet". `findSpots` looks at every number before it comes here.
- `HouseFacts`: what an app knows about houses. `createHouseMap` of
  `osm-h3/houses` makes one. Left out, nobody looks at houses.
  - `groundAt(cell, purpose?)`: `"outside"`, `"house"` or `"usableHouse"`.
  - `isInHouse(position, purpose?)`: for a point, `true` in a house, `false`
    outside, `undefined` while the map there is missing. With a purpose a house that
    is usable for it does not count, so the answer there is `false`.
- `Spot`: plain data that can go to and from a worker.

## Invariants & assumptions

- **80 tries, four numbers each:** which good cell, where in it (two), and which
  direction comes first. The first one that fits is taken. A circle has only
  one and draws the fourth number all the same.
- **Lots by the score.** A good cell comes up by the root of its rating: 9
  gives 3 lots and 2,000 gives 45. They are counted in tenths, 30 and 447, which
  is the root of the rating in hundredths, rounded down to a whole number. Whole
  numbers add up alike on every device. A cell that is allowed has one at least.
- **Nothing is placed in a house.** A try starts from a cell that is outside,
  and the middle of the ground is outside as well: a small cell is 8 m wide and
  can lie on both sides of a wall. So is the point of the place, `position`,
  which an outline to one side of it keeps away from the middle. Where that point
  is in a house the next direction is tried. The rest of the ground may reach
  over a wall.
  To forbid that costs 6 to 8 % of the places from 12 m of ground on.
- **A usable house is the last resort.** Only when nothing fits outside a second
  row of 80 tries starts from the cells in usable houses. Until then nobody asks
  which house is usable, because that can take more map. The middle of the ground
  and the point of the place lie in no other house there either: a drawn point is
  up to half a cell from the middle of its cell, and can lie just behind the wall
  such a house shares with the next.
- A house that is not known yet leaves the kind open. Whatever came after it in
  the row would hang on it.
- **A ground fits** when it stays 6 m or the radius of a small cell from the
  border, whichever is larger, and no small cell under it is forbidden, too
  steep or kept free.
- A ground therefore never reaches a small cell whose middle lies outside of
  the field, and such cells are not asked for.
- `bestGroundFirst` compares the mean rating under the ground in whole
  hundredths. The mean and not the lowest cell, because `minRating` already
  answers for the lowest. Of equal ones the earlier try is taken.
- **Two devices round alike when their ratings are alike.** A rating is a
  product whose last bit depends on the order of its factors. `hundredthsOf`
  drops the last bits before it rounds, so 1.155 counts the same either way. It
  still has a limit of its own (0.994999995 is 100 hundredths, one bit less is
  99), so whoever gives the ratings multiplies them in one order.
  `AffordanceIndex.settledRatings` does.
- **A slope counts in whole percent,** and `checkRules` takes no other limit. So
  10 lets everything below 10.5 pass.
- **A ground that lies on no small cell is no spot.** One of up to 2 cm can lie
  just on the line between two cells, where the touching rule finds none. That
  try is dropped, the next one starts elsewhere.
- A numbers' row is used up to the same place by a circle and an outline.

## Examples

```ts
const flat = flatFieldOf(grid, field);
const { ratings } = unknownCells(flat, kind, facts);
if (ratings.length === 0) spotIn(flat, kind, facts, circleShape(10), row);
```

## Tests

`spot.test.ts`: pinned spots, whole on good ground and inside the margin
(property), lots by the score, no middle and
no point of a place in a house, usable houses last and none beside them, no answer while a house is unknown, best ground first, each reason to find none, unknown cells, the
limit of a slope, the order of factors, and the limit where rounding
does not hide it.
