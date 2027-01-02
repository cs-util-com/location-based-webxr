# `mesh/feature-colours.ts` - what colour a road is, and how a colour tag is read

## Purpose

Turns a road's tags into a muted material colour, and reads the colour values
mappers write. A building's colours are `building-palette.ts`'s.

## Public API

- `Rgb` — packed `0xrrggbb`.
- `roadColour(tags): Rgb` — for the pedestrian classes (`PEDESTRIAN_CLASSES`:
  footway, path, steps, pedestrian, cycleway, platform) the class wins over
  `surface`; every other road takes `surface` → `highway=*` → default. A
  separately mapped sidewalk (`highway=footway` + `footway=sidewalk`) is
  `0xc6b49c`, lighter than the footway tan and still warm (O3's tone; the
  class still wins over `surface`); nothing is invented from `sidewalk=*` on a
  carriageway.
  With `variedRoads` asphalt counts as no surface, `concrete:plates` is read as
  concrete, a mapped `surface:colour` wins but on footways, and the tone is that
  of the street (`road-tones.ts`).
- `RoadColours.markings` - the zebra paint, `MARKINGS_RGB` = `0xf4f2ec` in
  `DEFAULT_ROAD_COLOURS` (lighter than the O3 lab's `0xd6d3ca`, which sat
  5.5 L* from today's light motorway grey). Read by `buildCity`, not by
  `roadColour`.
- `RoadColours.trackBed`, `trackRail` - the ballast of a railway track and its
  rails, by default a brown darker than the streets and a rail dark enough to
  read on it and on a street. Read by `buildCity`.
- `parseOsmColour(raw): Rgb | undefined` — `#rgb`, `#rrggbb`, and the colour
  names the corpus uses.
- `allRoadColours()` - the palette, for the tests.
- `luma(colour)`, `channelDistance(a, b)` — the measures the tests assert with.
- `REFERENCE_GROUND_RGB`, `DEFAULT_ROAD_RGB`.

## Invariants & assumptions

- **Semantic class is the base, `surface` is the override** (but on the ways of
  people on foot): `highway=*` is present by definition, so every road gets a
  colour everywhere on earth; `surface` is sparse.
- **Affordance-based colour was rejected.** The cells and areas own the
  heat ramp; a palette that read as "scores" would be two colour
  languages in the same hues.
- **The heat ramp stays the loudest thing on screen.** Enforced, not intended: every colour is asserted inside a lightness
  band and below a saturation ceiling.
- **Every road colour is contrast-checked against the ground.** This was
  measured once — an asphalt-reasoned `0x2f333d` moved 77 pixels out of 460
  800 — and that measurement now covers the whole palette instead of one
  constant. The check found a real defect on its first run: a five-digit hex
  literal (`0x969aa`) that parsed as a dark blue.
- **A malformed colour falls through rather than parsing to black.** `#gggggg`
  is a real thing people type, and a black building reads as a rendering
  failure.
- **Only the colour names seen in use are resolved**, to their CSS values
  (2026-11-07). The OSM wiki's Key:building:colour prefers hex and allows basic
  names; the corpus has 3 108 colour values, 2 597 hex, and the table holds
  every name among the rest (`grey` 377 times down to `blue` twice). A name
  outside it still falls through, because a wrong colour is worse than the
  palette's: it looks like a decision. `darkbrown` and `multiple` occur and are
  not CSS colours.
- **Every lookup table is a `Map`, never a plain object**. Tag values are free
  text; on an object `constructor`, `__proto__` or `toString` find inherited
  members, and `building:colour=constructor` drew a building in NaN. Those
  names now fall through to the defaults like any unknown value.
- **`REFERENCE_GROUND_RGB` is a copy of a value the demo owns**, which is the
  duplication this project distrusts — so the test asserts a _relationship_
  (contrast), and changing the demo's ground makes the test wrong rather than
  silently stale.

## Examples

```ts
parseOsmColour("#8899aa"); // 0x8899aa
parseOsmColour("red"); // 0xff0000
parseOsmColour("multiple"); // undefined
roadColour({ highway: "residential", surface: "gravel" }); // surface wins
roadColour({ highway: "footway", surface: "asphalt" }); // the class wins
```

## Tests

`feature-colours.test.ts`: the precedence of class and surface, the
fallbacks, the lightness band and saturation ceiling, the ground-contrast floor for every road colour, and the parser's
accepted and rejected forms.

## Colour schemes

- `roadColour(tags, colours?)` takes an optional `RoadColours` (a colour
  scheme's road part, `colour-scheme.ts`); absent, `DEFAULT_ROAD_COLOURS`,
  built from this file's own tables, so the one-argument call (the O3 lab
  calls it so) is unchanged.
- `roadsBySurface` false lets the class beat `surface` for car roads (a
  by-class scheme at surface-heavy Heidelberg); pedestrian classes and the
  sidewalk keep their precedence in every scheme.
- Road colours are written RAW into the chunk buffers (no linear
  conversion), so a scheme's road hex renders lighter than the same hex on a
  wall; pinned in `colour-scheme.test.ts`.
