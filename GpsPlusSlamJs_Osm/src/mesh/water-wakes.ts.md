# `mesh/water-wakes.ts`

## Purpose

The wakes of a bridge's pillars in the current: slower water, whirls to the left
and right in turn, and how much foam is carried.

## Public API

- `WaterPillar` (public of the package) - where a pillar stands, the direction of
  its bridge and its two sides. `bridge-pillars.ts` makes them.
- Inside `mesh/`:
  - `wakesOf(pillars, current)` returns `isNear(x, y)`, whether the mesh has to be
    fine there, and `at(x, y)`: the `wake`, 0 to 1, and what it adds to the `flow`.
  - `WAKE_M` - 70, the length of a wake.

No error modes.

## Invariants & assumptions

- **No current, no wake:** under 0.05 m/s.
- A bridge crosses at any angle; a pillar's width across the current decides how
  wide the wake is. Thinner than 3 m counts as 3 m, or no triangle could show it.
- **River and wake together run at most 1.7 times as fast as the river.** One pillar
  makes at most 1.55 of it and never meets the limit; under a bridge with several decks
  up to six stand one behind the other, and their whirls would add up to more than 5.
  The foam (`wake`) is not limited: it is the strongest pillar's, never a sum.
- The pillars are those that are drawn: `bridge-pillars.ts` is the only place that
  decides where one stands.

## Example

```ts
const wakes = wakesOf(city.waterPillars, currentOf(lines));
const { wake, flow } = wakes.at(x, y);
```

## Tests

`water-wakes.test.ts` - behind and not before, both sides in turn, still water, a
row of six at four distances against the limit, single pillars under it, a pillar along and across the current, `isNear` around every wake.
