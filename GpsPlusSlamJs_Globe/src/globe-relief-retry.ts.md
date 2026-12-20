# globe-relief-retry.ts

- Purpose: failed relief tiles asked for again. 3d-tiles-renderer 0.5.3
  marks a tile whose load failed and never asks for it again; a coarser
  tile stands in, and near the top of the tree its ground lies kilometres
  under the real one. A missing tile (404) is not a failure: the relief's
  fallback draws it from an ancestor (`globe-relief-fallback.ts`).

## Public API

- `RELIEF_RETRY` - `firstMs` 2,000 (the first wait) and `maxMs` 60,000
  (the longest).
- `createReliefRetry(tiles)` returns:
  - `step(nowMs, settled)` - once a frame, before the tiles' update. With
    a failure standing it starts the wait, and when the wait is over takes
    the failed tiles out of the tile set's cache, which unloads them, and
    announces `needs-update` (a tile set rests while the camera does), so
    its next update asks again for those still in view. Each round doubles
    the next wait up to `maxMs`; a settled view without a failure sets it
    back to `firstMs`.
  - `clean()` - no failure stands. False from a failed load until an update
    after they were taken out, so the frame between the two never counts as
    clean.
  - `dispose()` - takes the `load-error` listener off.
- `forgetFailedGrids(plugin)` - makes the library's terrain plugin drop a
  height grid whose load failed from its grid cache (private members of
  3d-tiles-renderer 0.5.3; a TypeError names what is missing). Without it
  the cache hands the old failure to every later tile over that source
  tile, and asking again sends no request. `globe-terrain.ts` installs it.

## Invariants and assumptions

- A failure counts wherever its tile lies, also out of view: the next
  round forgets it, and only tiles in view are asked for again. So a
  failure behind the camera holds `clean()` for one wait at most.
- The library's own `resetFailedTiles()` is not used (0.5.3): it throws on
  a tree with children not processed yet, and it leaves the tiles in the
  cache, which then refuses to load them.
- A tile that failed, was dropped by the cache and is loading again is left
  alone. The tile set's root is generated on the page and has no tile to
  ask for again.
- The library's `stats.failed` keeps counting every failure.
- Aborted loads raise no `load-error`.

## Example

```ts
const retry = createReliefRetry(terrain.tiles);
// each frame, before the update
retry.step(now, settled);
const refined = settled && retry.clean();
```

## Tests

- `globe-relief-retry.test.ts`: the first wait, a tile loading again left
  alone, clean only after an update, the doubling waits and their restart,
  and the listener's removal. `globe-terrain.test.ts` drives
  `forgetFailedGrids` through the real plugin: a failed grid is fetched
  again.
