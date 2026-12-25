# `world-land-ahead.ts`

## Purpose

Asks for the coarse land's height tiles with the page's first request, so that
they are in the browser's cache when the globe wants them.

## Public API

- `landAheadUrls(at, distanceM) -> string[]`: the relief's tiles over a place
  for a camera that far away, coarse to fine; from beyond 4 km without the
  finest two levels.
- `fetchLandAhead(at, distanceM, get?)`: reads them and forgets them. `get` is
  the network, `fetch` by default. It never throws or rejects.

## Invariants & assumptions

- **Why ahead.** The relief finds its tiles level by level: a tile is asked for
  only once its parent is drawn. The first of them left some 3 s after the
  page's start, behind the city's own tiles, and each level waited its turn
  again. For the first two seconds the line had been idle.
- Only four tiles are asked for on each level: those with one parent, as the
  relief splits a tile into all its children, and on the last level the four
  around the place, which the first picture needs. A wide view needs a few more at the sides, which the relief
  asks for as before.
- The addresses are the relief's own (`MAPTERHORN_URL_TEMPLATE`), and the
  server allows them to be cached; without a cache they would come twice.
- It is called where the globe is sure to be shown first (`main.ts`,
  `fetchGlobeAhead`), so no tile is read for a page without the globe.

## Examples

```ts
fetchLandAhead({ lat: 46.9822, lng: 7.7769 }, 2000);
```

## Tests

- `world-land-ahead.test.ts`: the addresses against those the relief asked for
  at a place in the Alps, near and from 30 km; the grid's bounds at the poles
  and the date line; every tile read whole, and a failure swallowed.
- `world-land-ahead.property.test.ts`: at any place, tiles in the grid that hold it.
- How much sooner the land comes needs a browser and a network.

No test data required.
