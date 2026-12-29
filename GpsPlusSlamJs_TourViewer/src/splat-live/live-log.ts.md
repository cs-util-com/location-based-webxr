# live-log.ts

## Purpose

The numbers of a round for the log.

## Public API

- `createRoundNumbers()` - `gap(ms)` for each time between two pictures of the
  moving view, `renewed(step, ms)` for each renewal, `line(result, kept)` for the
  round's line; the next round starts empty.
- `percentile(values, part)` - by nearest rank, null without values; the AR
  measurement uses it too.

## Invariants & assumptions

- A diagnostic buffer, not app state.
- Renewals are timed on the page: from the splat's arrival to its picture.
  Reading the splat off the card before that is in the worker's own pause and
  counts for how often it renews.

## Tests

`live-log.test.ts`; `ar-numbers.test.ts` for the percentiles of the AR measurement.
