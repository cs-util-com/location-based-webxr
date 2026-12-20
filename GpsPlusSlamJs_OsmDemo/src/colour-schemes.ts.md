# `colour-schemes.ts`

## Purpose

The OSM demo's colour schemes: one frozen table of looks, read by the page
(ground, plates, brightness trim, the dropdown) and by the worker (the city's
colours). Light stays with the light dialog.

## Public API

- `ColourScheme` - `{label, city: CityColourScheme, ground: GroundColours, brightnessTrim}`.
  - `GroundColours` (module-internal, not exported) - `{slope: GroundSlopeColours (linear), plates: 0xrrggbb}`.
  - `brightnessTrim` in `MIN_BRIGHTNESS_TRIM` (0.5) .. `MAX_BRIGHTNESS_TRIM` (2).
- `COLOUR_SCHEMES` - the table, in dropdown order: `today`, then the
  looks of `colour-scheme-looks.ts` (architect, blueprint, mediterranean,
  nordic, pastel, map, night, mono, contrast, urban, golden, dusk,
  bluehour, painted, oldtown, warmworld); a later look is
  appended, never inserted, so no sent link changes meaning; `ColourSchemeName` its keys;
  `COLOUR_SCHEME_NAMES`.
- `DEFAULT_COLOUR_SCHEME` (`"painted"`) - what a page opens in when its link
  names no scheme; it belongs with the painted ground (`ground-mode.ts`).
- `AR_COLOUR_SCHEME` (`"today"`) - what AR builds whatever is chosen, and what
  a mesh or a request without a name is taken to be.
- `validateColourScheme(scheme)` - `TypeError` (no label, malformed city
  scheme via the library's `validateCityColourScheme`) or `RangeError`
  (slope colour, plates colour, trim); returns its input.
- `isColourSchemeName(value)` - own keys only (`toString` is not a scheme).
- `colourSchemeOf(name | undefined)` - the entry; unknown or absent gives
  `AR_COLOUR_SCHEME`'s.
- `resolveColourScheme(name | null, warn?)` - a link's `?scheme=`: absent gives
  the default silently, unknown gives the default with one warning (the
  `?grade=` rule of `globe-grade.ts`).
- `schemeLinkValue(name)` - the `?scheme=` value naming a scheme: `null` (no
  parameter) for the default. `main.ts` writes it on boot and on every
  switch, so an unknown or default name leaves the link at once.

## Invariants & assumptions

- `today` IS the library's default look by reference:
  `DEFAULT_CITY_COLOUR_SCHEME`, `DEFAULT_GROUND_SLOPE_COLOURS`,
  `PLATE_COLOUR`, trim 1.
- **The page's default and AR's scheme are two constants.** Code that fills in
  a missing name of something BUILT takes `AR_COLOUR_SCHEME`; code that reads
  or writes a link takes `DEFAULT_COLOUR_SCHEME`.
- Every entry is validated when the module loads; a broken one fails every
  importer at once.
- The NAME crosses the worker boundary, never the scheme: small, part of the
  build key, and the worker cannot be handed an unvalidated scheme.
- The page applies the colours of the scheme a part was BUILT in
  (`CityPart.colourScheme`), not the choice: the ground never changes
  before its buildings, and AR gets the page colours of `AR_COLOUR_SCHEME`
  without a rule of its own.
- No three.js import (the worker reads this module).

## Examples

```ts
const name = resolveColourScheme(
  new URLSearchParams(location.search).get("scheme"),
);
const look = colourSchemeOf(mesh.colourScheme);
buildingView.setGroundColours(look.city.ground, look.ground.slope);
```

## Tests

- `colour-schemes.test.ts` - the two constants, `today` by reference, every entry validates,
  each refusal, own-key names, link resolution with one warning, the
  build-failure round trip.
- `colour-schemes.property.test.ts` - any link value resolves into the table;
  the failure message reads back any scheme name whatever the cause; every
  name resolves to itself silently; every scheme has every road and land-use
  class.
