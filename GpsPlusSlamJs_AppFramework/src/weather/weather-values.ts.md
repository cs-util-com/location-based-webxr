# `weather-values.ts`

## Purpose

The one check every weather value passes, whether it comes from a service or from the device's storage.

## Public API

- `checkedHours(raws)`: each hour with only the values that check out, sorted by stamp, the first of two with the same stamp; a stamp of `-0` (JSON can hold one) becomes `0`; one without a finite `atMs` or a `kind` is left out.
- `scaled(value, factor)`, `fallenWater(mm, asSnow)`, `stampMs(value)`: the parsers' unit, amount and stamp helpers; each gives undefined (or nothing) for a value that is not usable. None throws.

## Invariants & assumptions

- Each value is judged alone: a bad visibility costs the visibility. The three cloud layers go together, and so do the wind's speed and direction, because one without the other says nothing.
- Shares must lie in 0 to 1. The other bounds (1000 km, -100 to 70 °C, 500 mm/h, 150 m/s) lie past every record on Earth, so they catch fillers and wrong units only.
- A known amount of rain is a known zero of snow and the other way round. An amount without a word for its kind counts as rain.

## Example

```ts
checkedHours([
  { atMs: 0, kind: 'forecast', cloudCover: 1.5, visibilityM: 900 },
]);
// [{ atMs: 0, kind: 'forecast', visibilityM: 900 }]
```

## Tests

`weather-services.property.test.ts` (any JSON is refused or gives values in range), `weather-services.test.ts` (real answers).
