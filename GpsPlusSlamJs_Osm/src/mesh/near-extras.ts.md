# `near-extras.ts`

## Purpose

How each extra that is seen near the camera only is built: a table by the names of
`city-extras.ts`, which `buildCityDetails` runs through.

## Public API

Not on the package entry.

- `NEAR_EXTRAS`: for a name, `(to, features, options) => void`.
- `NearExtraTarget` (`to`): `out` for lines and things that are there once
  (`near-details.ts.md`), `models` for what stands in many places (`near-models.ts.md`),
  `parts` for what has a draw of its own.
- `NearExtraParts`: those parts by name, so far `graves`. `CityDetails` has the same fields:
  a new one is a line here and one `to.parts.name = ...` in the extra, set only where there
  is something to draw.
- `NearExtraOptions`: `frame`, `groundHeightM?`, `box`, `colours`, `roadLiftM`.
- No error modes of its own.

## Adding an extra

Two lines, each at its place in the alphabet, and a file that builds it:

```ts
// city-extras.ts
"parked-cars": { isUsual: true },

// near-extras.ts
"parked-cars": (to, features, options) => addParkedCars(to.models, features, options),
```

## Invariants & assumptions

- **The order of the table is the order of the build,** whatever the order of the names asked
  for, so the same choice gives the same buffers.
- `features` holds every feature once. An extra builds nothing outside `options.box`.
- **Every typed array handed over is built anew for each call.** The worker moves it to the
  page, so one kept in a cache would be empty at the next build.
- A name of the list without a line here is built elsewhere: `city-extras.ts.md`.

## Tests

`near-extras.test.ts`: the order. `city-details.test.ts`: an extra is built when asked for,
once, and not otherwise.
