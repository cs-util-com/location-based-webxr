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
- `spotIn(field, kind, facts, shape, row): Spot | null`: the spot, or `null`
  when none of the tries fits. Ask `unknownCells` first: a cell nobody knows
  counts as forbidden here.
- `hundredthsOf(rating)`: a rating in whole hundredths.
- `GroundFacts`: what the app answers per small cell. `undefined` always means
  "not known yet". `findSpots` looks at every number before it comes here.
- `Spot`: plain data that can go to and from a worker.

## Invariants & assumptions

- **80 tries, four numbers each:** which good cell, where in it (two), and which
  direction comes first. The first one that fits is taken. A circle has only
  one and draws the fourth number all the same.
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
- **A slope counts in whole percent, its limit as it is written.** So 10 lets
  10.49 pass and 10.5 does too, and neither lets 10.51 pass.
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
(property), best ground first, each reason to find none, unknown cells, the
limit of a slope, the order of factors, and the limit where rounding does not hide it.
