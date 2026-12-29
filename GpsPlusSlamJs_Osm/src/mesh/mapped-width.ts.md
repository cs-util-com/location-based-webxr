# `mapped-width.ts`

## Purpose

Reads the tag `width` of a way, and refuses what no way of its kind can be. Whoever
draws, clears or plants along a way gets the same answer.

## Public API

Internal to the library.

- `mappedWidthM(tags, kind): number | undefined` - metres, above 0 and at most the
  kind's limit. Never throws. The caller falls back to what is usual for the way.
- `WidthKind` - `carriageway` (60 m), `path` (30), `square` (100: steps and pedestrian
  streets), `running-track` (60), `jetty` (100).

## Invariants & assumptions

- **A refused width is as good as none:** the way is drawn at its usual width, not left
  out and not cut to the limit.
- **The limits are far above what is mapped.** In 40 map cells of 22 cities on five
  continents, 5,270 of 181,673 ways drawn as roads have a width. The widest are steps of
  65 m, a pedestrian street of 34 m, a driveway of 32 m, a street of 27.4 m, a path of
  20 m and a footway of 18 m. No limit refuses one of them, nor would 40 m for
  carriageways, 25 for paths and 65 for squares; 25, 15 and 50 would refuse 11 real ones.
- So a slip inside the limit (15 for 1.5) is still believed.
- Walls and hedges read their own `width` (`barriers.ts`).

## Example

```ts
mappedWidthM({ width: "7 m" }, "carriageway"); // 7
mappedWidthM({ width: "3000" }, "path"); // undefined
```

## Tests

`mapped-width.test.ts`: the limits per kind, what is no length, widths that are really
mapped. `mapped-width.property.test.ts`: any text gives nothing or a width the kind can
have. That each caller asks it: `roads.test.ts`, `graves.test.ts`,
`pavements.test.ts`, `stair-steps.test.ts`, `pier-decks.test.ts`, `ground-tint.test.ts`,
`road-markings.test.ts`.
