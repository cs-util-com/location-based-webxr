# `allocate/rules.ts`

## Purpose

The rules of an allocation as plain data, and the check that turns them into
the filled-in form the other files read. No kind is known by name.

## Public API

- `checkRules(rules, options?): RulesCheck`
  - `{ ok: true, rules }`: every blank is filled in, the kinds are sorted by
    priority, and `rules.distanceM(a, b)` answers for every pair.
  - `{ ok: false, mistakes }`: every mistake at once, each with its kinds, its
    property and what to write there. It never throws, also not for a value that
    is no rule set at all.
  - `options.ratingColumns`: the ratings the app has. Without them a misspelt
    `ratingColumn` cannot be told from a real one, and unrated ground counts as
    average, so an app that knows its columns should hand them over.
- `regionSizeFor(km): RegionSize`: the nearest of the three region sizes.
- `REGION_WIDTH_KM`, `REGION_FIELDS`: width and most fields of each size.
- Types: `AllocationRules`, `KindRule`, `PairRule`, `CheckedRules`,
  `CheckedKind`, `KindPromise`, `RuleMistake`.

## Invariants & assumptions

- **A set with one mistake is not used in part.**
- Refused as well, because it would be ignored in silence otherwise: a property
  nobody reads, `atLeast` without a region, two kinds with one priority, a pair
  that stands twice.
- `"inside"` is refused as "not supported yet".
- `minRating` starts at 0.01: a rating of 0 forbids ground for every kind.
- A ground of 120 m or more is refused: no field is wide enough for it and its
  margin. A distance above 3,000 m is refused: it would ask for more map than a
  phone can hold.
- An empty list of kinds is allowed: an app may leave out every kind.

## Examples

```ts
const check = checkRules({
  kinds: [
    { kind: "stage", priority: 1, groundSizeM: 30, oneFieldIn: 10 },
    { kind: "kiosk", priority: 2, groundSizeM: 20, oneFieldIn: 4 },
  ],
  pairs: [{ kinds: ["stage", "kiosk"], rule: 30 }],
});
if (!check.ok) show(check.mistakes);
```

## Tests

`rules.test.ts`: the defaults, the whole list of mistakes at once, what would
leave the order open, promises no region can keep, unknown names, and values
that are no rule set.
