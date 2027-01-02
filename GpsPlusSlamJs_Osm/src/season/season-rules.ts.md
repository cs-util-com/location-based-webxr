# `season/season-rules.ts`

## Purpose

What a date, a place and its height say about the year: how far leaves have
turned, where snow lies, whether a morning is white. Pure numbers, one rule for
the whole Earth, no list of places. Drawn by
[`season-look.ts`](../three/season-look.ts.md).

## Public API

- `seasonAt(place) -> SeasonState`: everything a view needs for a day: the leaf
  season at the place (`foot`, `footM`) and 1,000 m above it (`top`, `topM`), the
  snow line and the tree line.
- `leafSeasonAt(place) -> LeafSeason`: `autumn`, `winter`, `blossom`, `fresh`, each
  0 to 1, and two shares: `turning` (leaf trees that change at all) and `red`
  (of those, the ones that turn red and not yellow).
- `snowLineM({ instantMs, lat, lng }) -> number`: metres over the sea above which
  snow lies.
- `frostAt(place) -> number`: how white a morning is, 0 to 1. `sunElevationRad` in
  radians, `rising` whether the sun climbs, `weather` the hour's report if known.
- `townSnowFrom(hours) -> number`: how much snow lies where the date alone promises
  none, 0 to 1, from reported hours, the oldest first. Hours that say nothing
  count as dry and 0 degrees.

None of them throws for finite input; a latitude or longitude that is no finite
number is a `RangeError` from [`climate.ts`](../region/climate.ts.md).

## The rules

- **Leaves.** Autumn comes 2.5 days later per degree toward the equator, spring 2
  days sooner; both move by a day per 40 m of height. The south is half a year
  on. Seasons fade in between 24 and 34 degrees of latitude and not at all in a
  tropical climate. About half of the leaf trees
  stay green where winters are mild: in a Mediterranean or desert climate, in the
  subtropics up to about 35 degrees, and everywhere in the south. Red is for eastern North America and eastern Asia.
- **Snow line.** The mean height of lasting summer snow by latitude, up to 2,000 m
  lower in the middle of February and up to 800 m higher where it is dry.
- **Never below 500 m by the date alone.** Farther down snow comes and goes with
  the weather even in cold countries, and a map must not claim it. So a cold
  low city (Montreal, Moscow) is white only by a report.
- **Frost** lies from before sunrise until the sun is 14 degrees high, after a
  night below zero. Without a report the climate says how cold nights usually
  are, and a fixed number per day and half degree picks the clear ones.

## Invariants and assumptions

- Every share is 0 to 1 and every height finite, at any place and date.
- From one day to the next nothing jumps, so a clock may run through the year.
- The same place and day give the same answer at every visit.
- Dates and heights are rules of thumb: a real autumn is easily two weeks off.

## Example

```ts
const day = {
  instantMs: Date.UTC(2026, 0, 20),
  lat: 46.6,
  lng: 8.6,
  heightM: 1440,
};
seasonAt(day).snowLineM; // about 1,100: the village is white
```

## Tests

- `season-rules.test.ts`: both hemispheres, the tropics, height, the climates, the
  snow line of known ranges, the low town, frost with and without a report, snow
  that falls and melts.
- `season-rules.property.test.ts`: finite shares everywhere, small daily steps.
