# `recordings-map.ts`

## Purpose

The small Leaflet map on the page "Older recordings": how many recordings crossed each place, a tap on a place, and the way of the chosen recording.

## Public API

- `createRecordingsMap(box, onPlace)`: null when no map can be made (logged), so the page works without one. `onPlace` hears the ids of the recordings at a tapped place, and null when that place is tapped again.
  - `show(recordings, place)`: draws the tiles; `place` is the tapped one, drawn highlighted.
  - `showWay(path)`: draws this way instead of the last; an empty one draws none. The map moves only when the way lies outside it.
  - `resized()`: call after the box was hidden or changed its size.
  - `destroy()`.

## Invariants & assumptions

- A place is an H3 tile whose size follows the zoom (`map-tile-index.ts`). Cells that are no valid H3 cells are left out.
- While recordings arrive, the map takes every place in, until a person touches it. A map that then moved by itself could not be used.
- Tiles are drawn again only when the zoom level, the place or the recordings changed.

## Example

```ts
const map = createRecordingsMap(box, (place) =>
  store.dispatch(olderNarrowed({ place }))
);
map?.show(selectListedRecordings(older), older.place);
```

## Tests

- `recordings-map.test.ts` runs the real Leaflet in jsdom: counts, tapping, a broken cell, later places in and out of view, one way at a time, and no map.
- `playwright-tests/map-browser.spec.js` taps it in a browser.
