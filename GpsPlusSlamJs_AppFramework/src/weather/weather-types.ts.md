# `weather-types.ts`

## Purpose

The weather block's data types, the interface a service implements, and the two rules every service shares: how a place is rounded and how far ahead is asked.

## Public API

- `WeatherPlace` `{lat, lng}` in degrees; `WeatherServiceId`; `WeatherCredit` `{short, text, href, licence: {name, href}}`.
- `WeatherValues`: one hour as a service gave it. `WeatherHour`: the same as the source gives it, with `origin` `{service, fetchedAtMs, kind}` in place of `kind`.
  - At the stamp: `cloudCover`, `cloudLayers`, `visibilityM`, `fogFraction`, `relativeHumidity`, `temperatureC`, `windGround`.
  - Over the hour BEFORE the stamp: `rainMmPerH`, `snowMmPerH` (as water), `sunshineShare`.
- `WeatherService`: `id`, `credit`, `covers(place)`, `window(nowMs)`, `requestUrl(place, nowMs)`, `parse(body, place)` (throws `TypeError` for a body without a usable hour). A further service is one more object of this shape in `weather-source.ts`'s list.
- `WeatherAnswer`: one service's checked hours for one place.
- `roundedPlace(place)`: to 0.1 degree, longitude wrapped into [-180, 180); undefined for a value that is no place.
- `utcDayStart`, `lastAskedMs` (the end of the sixth day after today, UTC), `HOUR_MS`, `DAY_MS`.

## Invariants & assumptions

- A missing field means "not known", never zero.
- `requestUrl` gets a rounded place; only the source calls it, and it rounds first.
- Snow on the ground, direct and diffuse light and the wind at cloud height have no field, because neither service gives them.

## Example

```ts
roundedPlace({ lat: 46.98, lng: 367.77 }); // { lat: 47, lng: 7.8 }
```

## Tests

`weather-services.test.ts` (rounding, wrapping, refusal), `weather-services.property.test.ts` (one decimal at most in any request).
