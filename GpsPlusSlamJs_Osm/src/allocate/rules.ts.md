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
  nobody reads, in the rule set (`pair` for `pairs`), a kind or a pair, a gap in a
  list, `atLeast` without a region, two kinds with one priority, a pair
  that stands twice.
- `"inside"` is refused as "not supported yet".
- `minRating` starts at 0.01: a rating of 0 forbids ground for every kind.
- `maxSlopePercent` is a whole number. Slopes are counted in whole percent
  (`spot.ts.md`), so a fraction in the limit would do nothing.
- A name with blanks around it is refused, because nobody sees the difference,
  and one with half of a surrogate pair, because the draws cannot write it.
- **A ground above 79 m is refused.** The narrowest field of the H3 grid is
  91.5 m wide inside its border (measured at 400,000 points and around all
  pentagons), and a ground keeps 6 m to each side. Fields differ: half of them
  are wider than 131 m, those of central Europe about 125 m. A larger ground
  would fit in many of them, but not everywhere.
- **A distance above 3,000 m is refused, and so is a longer reach.** The reach
  measures how far away a field can lie that decides about another one: the
  largest distance of every kind added up, and the widest promised region. It is
  no exact bound: a kind looks at itself and at stronger ones, so its distance
  can count twice. Regions lie inside each other, so only the widest one counts.
- More than 32 kinds are refused.
- **The limits of reach and kinds are provisional.** They rest on how many
  fields one field asks for when nothing is known, on the H3 grid at 47 degrees
  and with every kind wanting every field, the worst case:
  - one kind at 3,000 m: 1,400 fields; two kinds at 1,500 m: 5,000; eight at
    375 m: 10,700; ten at 300 m: 14,600; 32 at 90 m: 9,200.
  - 300, 300 and 150 m with regions of 0.9 and 0.35 km: 900 to 1,500.
  - Five kinds at 300 m with two regions of 0.9 km: 4,900, and 1,700 when each
    kind wants every fourth field.
  - Above the limit: one kind at 3,000 m with a region of 2.4 km: 12,700.
  - A field takes some 45 ms of work on a desktop computer, so rules near the
    limit are possible, not advisable.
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
leave the order open, promises no region can keep, slopes in whole percent, the
limits of ground, reach and kinds, a list that is far too long, names, gaps in a
list, and values that are no rule set.
