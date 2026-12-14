# `boot-orbit.ts`

## Purpose

Decides when the link's hands-off orbit (`orbit=<seconds>`) starts: after
the boot's first city build has landed, then once the forests are drawn
(`forest-settled.ts`). `main.ts` calls it once at the end of the boot with
the boot's promise.

## Public API

- `startOrbitAfterBoot({ boot, forests, progress, view, seconds })`:
  - calls `view.markOrbitWaiting()` at once (`data-orbit="waiting"`);
  - once `boot` resolves, reads `progress()` and queues
    `view.startOrbit(seconds)` on `forests` (`whenSettled`);
  - never starts after a rejected `boot`, and does not rethrow: the boot's
    own `await` reports the failure.
- `BootOrbitOptions`: what it takes; its `view` is any object with
  `markOrbitWaiting()` and `startOrbit(seconds)` (`BuildingView`).

## Invariants & assumptions

- The boot comes first. With the forests off, the forest wait is settled
  from the start, so without the boot wait the orbit started with the page
  and its frames timed the boot's load.
- The forest progress is read when the boot has landed, not when the orbit
  was asked for: by then the first mesh has called `dataChanged()`, so a
  forests-on layer reads its real state for the city's tiles.
- `data-orbit="waiting"` stays until the orbit starts. A wait that never
  ends (the boot failed, or `ready` with nothing drawn and tiles pending
  for good) shows as `waiting`, never as a link without an orbit.

## Examples

```ts
const boot = Promise.all([loadTerrain(...), refresh()]);
if (orbitSeconds !== undefined) {
  startOrbitAfterBoot({
    boot,
    forests: forestsSettled,
    progress: () => ({
      state: forestLayer.state,
      tiles: forestLayer.tiles,
      pending: forestLayer.stats().pending,
    }),
    view: buildingView,
    seconds: orbitSeconds,
  });
}
await boot;
```

## Tests

- `boot-orbit.test.ts`: waiting at once and no start before the boot lands
  (forests off); after the boot, a wait for drawn forests; the progress
  read when the boot lands; no start after a failed boot.
- `playwright-tests/scene-3d.spec.js`: the orbit's states with the forests
  off (`waiting`, then `running` only after the city build, then `done`)
  and on (`running` only with forest tiles drawn; a drag stops it).

No test data required.
