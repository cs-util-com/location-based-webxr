# `bright-sky.ts`

## Purpose

Bright Sky (data of the German weather service, DWD) as a `WeatherService`: measured hours of the last two days and a forecast, in part of Europe.

## Public API

- `BRIGHT_SKY`: the service. `parse` throws `TypeError` for a body without a weather list or a usable hour.

## Invariants & assumptions

- **Reach:** 36 to 61 north, 10 west to 20 east. Inside it nine cities had complete rain amounts; two cities on other continents had none. The edges themselves are not measured. An answer without amounts is refused by the source in any case.
- **Past hours have gaps.** They exist only where and as the stations report: of the 50 hours before one evening, one place had 4, another had 50 but a cover in 4 of them, a third a cover about every third hour, others nearly all. The newest hours and the forecast were complete everywhere asked.
- **Units** (`units=dwd`): wind km/h, visibility m, precipitation mm of the hour before the stamp, sunshine in minutes of that hour.
- Snow where `condition` is `snow`; sleet, hail, a missing word and every other word count as rain.
- `sunshineShare` only where the sun was up in the middle of the hour: 0 minutes at night say nothing about the sky.
- `kind` follows the entry's source: `forecast`, or measured for every other `observation_type`; an entry whose source is not listed counts as forecast, the weaker claim.
- The request names whole UTC days around today, so it does not tell the time the scene shows.
- Free for all purposes, no key, no published limit, run by one person: few requests are a courtesy here.

## Example

```ts
BRIGHT_SKY.covers({ lat: 48.2, lng: 16.4 }); // true
```

## Tests

`weather-services.test.ts`, `weather-services.property.test.ts`; fixtures `weather-fixtures.ts` (real answers, shortened).
