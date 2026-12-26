# `visitor-city.ts`

## Purpose

Finds the larger city nearest to a visitor, so that a page opened without a
place starts somewhere the visitor knows. The place comes from what the edge
already derived from the connection (`request.cf`); no other service is asked,
and nothing of the visitor is answered or stored.

## Public API

- `cityFor(hints, at?, cities?): StartCity | undefined` is the choice, free of
  any host. `VisitorHints` holds latitude, longitude, country and time zone of
  the address and the time zone of the device; each may be missing.
  - It gives the nearest city of the visitor's own country. A country without
    a city in the list gives none.
  - Without usable coordinates, or when the clocks of the address and the
    device differ (a VPN, roaming), it gives the first city of the device's
    time zone. The list is sorted by population, so that is the largest.
  - Without anything usable: `undefined`.
- `handleVisitorCity(request): Response` answers
  `GET /api/visitor-city?tz=<IANA zone>[&at=<lat>,<lng>,<country>]` with
  `{ city: { name, country, lat, lng } | null }`. `at` stands in for the
  visitor's own place, to try another. Any other method: 405.
- `VISITOR_CITY_PATH` is the route.

## Invariants & assumptions

- **Never cached** (`no-store`): the address is the same for every visitor,
  the answer is not.
- **`request.cf` is not trusted to be there or well formed.** Its coordinates
  are strings; anything that is no number in range counts as missing.
- The clocks are compared by their offset now, not by name: Berlin and
  Amsterdam are the same clock.
- On mobile lines the address can be 200 km off, so the caller should not
  claim that the city is near.

## The list (`start-cities.ts`)

- **A city is listed only when the tile store holds its cell and the six
  around it, and its first view was looked at.** Without stored tiles most
  cities show no houses for longer than a visitor waits.
- Names, places and time zones come from GeoNames (CC BY 4.0), which asks for
  a credit where the list is used. Cities with a viewpoint of the demo use it,
  because a list point can lie a kilometre beside the landmark.

## Examples

```ts
cityFor({ lat: 48.37, lng: 10.9, country: "DE" })?.[0]; // "Munich"
```

## Tests

`visitor-city.test.ts`: the nearest city of the own country, across the 180th
meridian too, no city across a border, the time zone fallback, a VPN, every
entry of the list finding itself, the answer's fields and headers.
`site-worker.test.ts` covers the dispatch.
