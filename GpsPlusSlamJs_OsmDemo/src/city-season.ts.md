# `city-season.ts`

## Purpose

Joins the library's season (`createSeasonLook` and `seasonAt` in `osm-h3`) to the
page: reads the link, works out the scene's day, and follows the scene's clock,
place and weather reports.

## Public API

- `citySeasonAtBoot(search, warn?) -> CitySeasonMode`: `season=`: `auto` (also
  without the key), `snow`, `frost`. Anything else is `auto` with one
  warning.
- `citySeasonDay(options, datumM) -> SeasonDay`: the day to show. `snow` and
  `frost` force theirs.
- `createCitySeason(options) -> CitySeason`: `options` has the `mode`, `now()` (the
  scene's moment and place), `sunHeight(ms, place)` in radians and, on a page with
  live weather, its source.
  - `applyToGround(material)`, `setOrigin(origin)`, `prepareFrame({ scene, eye,
datumM })`, `onTile`, `matchGlobe(matrix)`, `setEnabled(on)`.

## Invariants and assumptions

- It is the extra `season` in `CITY_EXTRAS`: usual, left out by `without=season`.
- **Snow in a low town needs a report.** The reported hours of the last two days
  count (`weather=live`); without that key a town below the snow line has none.
  Nothing is requested here: it reads what the weather source has.
- The day is worked out again once a minute of the scene's time, and when the
  place, its height or the hour's report changes.
- It asks for no frame: snow does not move.
- In AR it is off, because there the real street is in view.

## Example

```ts
const season = createCitySeason({ mode: "auto", now, sunHeight });
season.applyToGround(groundMaterial);
// Before each frame:
season.prepareFrame({ scene, eye: camera.position, datumM: 1440 });
```

## Tests

`city-season.test.ts`: the key, no snow without a report, snow after reported
snowfall, both forced looks, frost in the morning only, once a minute, a report
that comes late.
