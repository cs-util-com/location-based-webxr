# `far-land-cycle.ts`

## Purpose

Decides when the land around the city (`?farland=on`) is asked for from the
worker, and when the drawn one is taken away.

## Public API

- `createFarLandCycle({ worker, apply, warn })` returns a `FarLandCycle`:
  - `groundChanged({ frameOrigin, field })`: the page has put this ground under
    the city. Land stitched to another ground goes at once; the new one is asked
    for.
  - `cityStands()`: from now on the land may be fetched. Nothing is asked for
    before. `main.ts` calls it once, when the city's first part has come
    ([`city-arrival.ts`](./city-arrival.ts.md)): the
    neighbour ring and the forests take up to a minute more, and until the land
    comes the houses stand on a plate.
  - `setAr(on)`: in AR the land goes, a request in flight is stopped and none is
    made; leaving AR asks again. `main.ts` calls it as soon as a session runs.
  - `apply(land | undefined)` draws it or takes it away; `warn(message, error)`
    is told of a failed call or a failed drawing.
- `savesData(navigator)`: whether the browser was told to save data
  (`navigator.connection.saveData`). `main.ts` then makes no cycle at all.

## Invariants & assumptions

- **The land belongs to one ground.** The worker stitches it to the edge of the
  height grid it holds, so land for another centre, height zero or frame would
  leave a gap. A reply is checked against the ground it was asked for, since the
  worker may already hold the next one.
- **Better heights for the same place keep the old land** until the new one is
  there. When the ground moves, the far land is gone for the short time of its
  loading.
- **A failure keeps the view without it.** Without data the worker answers `undefined`,
  and a failed call only warns. Nothing is tried again until the ground changes.
- **Its state stays in the closure, not in the store**: what is loading and what
  is drawn, like in `terrain-cycle.ts`. No other view reads it, and no component
  could redraw from it. `ar` follows the session handle in `main.ts`, which is
  not in the store either.
- Only the newest request counts (`latest-only.ts`).

## Examples

```ts
const farLand = createFarLandCycle({ worker, apply, warn: console.warn });
farLand.groundChanged({ frameOrigin, field });
farLand.cityStands(); // the first request
```

## Tests

`far-land-cycle.test.ts`: no request before the city stands, in AR or without a
ground; a move takes the land away and asks again; a reply for an older ground
is dropped; AR stops the request in flight, and leaving it asks again; a failed call warns and draws nothing; the data saver's flag.
