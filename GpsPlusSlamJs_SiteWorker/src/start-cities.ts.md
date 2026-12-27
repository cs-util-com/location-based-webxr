# `start-cities.ts`

## Purpose

The cities `visitor-city.ts` chooses from.

## Public API

- `StartCity` is `[name, country, lat, lng, timeZone]`, with the country as
  ISO 3166-1 and the zone as IANA name.
- `START_CITIES` lists them, the most populous first.

## Invariants & assumptions

- **A city is listed only when the tile store holds its cell and the six
  around it, and its first view was looked at.** Without stored tiles most
  cities show no houses for longer than a visitor waits.
- Names, places and time zones come from GeoNames (CC BY 4.0), which asks for
  a credit where the list is used. Cities with a viewpoint of the demo use it,
  because a list point can lie a kilometre beside the landmark.
- The order decides which city stands for a time zone.

## Example

```ts
START_CITIES.find(([name]) => name === "Tokyo"); // ["Tokyo", "JP", ...]
```

## Tests

`visitor-city.test.ts` checks every row: a usable place, a country code, a
zone that browsers report by a name the code knows, and that the city is the
nearest one to itself.
