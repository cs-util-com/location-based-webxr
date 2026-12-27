# `visitor-start.ts`

## Purpose

Opens a page whose address names no place over the larger city nearest to the
visitor. The city is written into the address before the page starts, so
everything that reads a place from there needs to know nothing of it.

## Public API

- `visitorCity(search, { fetch, timeZone, waitMs? }): Promise<VisitorCity | undefined>`
  asks the site's `/api/visitor-city`. It asks nothing when the address names
  a place or a camera target, usable or not, or holds `near=off`. `near=<lat>,<lng>,<country>`
  tries another visitor's place. It never rejects.
- `readCity(body): VisitorCity | undefined` validates the answer.
- `citySearch(search, city): string` is the query with the city's place, a
  camera `CITY_VIEW_DISTANCE_M` (1,500 m) away, and no `near`.
- `CITY_LIST_CREDIT` is the credit the city list's licence asks for.

## Invariants & assumptions

- **The start waits at most `VISITOR_CITY_WAIT_MS` (1.5 s).** Any failure, a
  host without the route included, leaves the default place.
- A reload keeps the city, because it is in the address by then.

## Examples

```ts
const city = await visitorCity(location.search, { fetch, timeZone });
if (city) url.replace(citySearch(location.search, city));
```

## Tests

`visitor-start.property.test.ts`: any answer, and any city through the address.
`visitor-start.test.ts`: no request for an address with a place, the query
sent, every kind of bad answer, a server that never answers, and that the
page's own readers take the written address.
