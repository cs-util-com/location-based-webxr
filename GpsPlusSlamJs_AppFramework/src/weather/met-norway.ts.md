# `met-norway.ts`

## Purpose

MET Norway's location forecast (`complete`) as a `WeatherService`: the whole Earth, from the running hour on.

## Public API

- `MET_NORWAY`: the service. `parse` throws `TypeError` for a body without a time series or a usable hour.

## Invariants & assumptions

- **Amounts move by one hour.** `next_1_hours` at 13:00 is the water that falls until 14:00, so it lands on the 14:00 hour. The first hour of an answer therefore has no amount.
- Snow where the hour's `symbol_code` contains `snow`; sleet counts as rain.
- After about 60 hours the stamps are 6 hours apart and carry 6-hour sums only; the sums are not read, the sky is.
- No visibility (it gives a fog share instead), no sunshine, no past hours.
- **The request has no header of our own.** One would cause a preflight, which the service refuses. It knows a website by the `Origin` header the browser sends, allows that for low traffic, and wants a caching proxy for high traffic.
- Its terms: CC BY 4.0 / NLOD, commercial use allowed, a credit required.

## Example

```ts
MET_NORWAY.requestUrl({ lat: 59.9, lng: 10.8 }, Date.now());
```

## Tests

`weather-services.test.ts`, `weather-services.property.test.ts`; fixture `weather-fixtures.ts` (a real answer, shortened).
