# `boot-orbit.ts`

## Purpose

Decides when the link's hands-off orbit (`orbit=<seconds>`) starts: once
the boot has landed and a full city mesh is drawn, then once the forests
are drawn (`forest-settled.ts`). `main.ts` calls it once at the end of the
boot with the boot's promise, and tells it from `onMesh` when a full mesh
lands.

## Public API

- `startOrbitAfterBoot({ boot, forests, progress, view, seconds, cue? })`
  returns a `BootOrbit`:
  - calls `view.markOrbitWaiting()` at once (`data-orbit="waiting"`);
  - once `boot` has resolved AND `cityDrawn()` has been called, in either
    order, reads `progress()` and queues `view.startOrbit(seconds)` on
    `forests` (`whenSettled`), once, with `cue` when given
    (`startOrbit(seconds, cue)`; `main.ts` passes `groundswitch`'s switch);
  - never starts after a rejected `boot`, and does not rethrow: the boot's
    own `await` reports the failure.
- `BootOrbit.cityDrawn()`: a full city mesh has landed. Only the first call
  counts; later ones (a click, a scheme switch) change nothing.
- `BootOrbitOptions`: what it takes; its `view` is any object with
  `markOrbitWaiting()` and `startOrbit(seconds, cue?)` (`BuildingView`);
  `cue` is an `OrbitCue` (`building-view.ts`), run once that many seconds
  into the turn.

## Invariants & assumptions

- The boot comes first. With the forests off, the forest wait is settled
  from the start, so without the boot wait the orbit started with the page
  and its frames timed the boot's load.
- A resolved boot is not a drawn city. The boot's refresh
  (`refresh-cycle.ts`) returns normally after a failed city build
  (`mesh.kind === "failed"`), a caught fetch error and a superseded run, so
  the boot resolves with an empty scene. The orbit then stays `waiting`
  until a later refresh draws a full mesh, and starts then.
- `main.ts` calls `cityDrawn()` in `onMesh` for a full mesh, after
  `forestLayer.dataChanged()`, so the forest progress read then is the
  layer's real state for the city's tiles.
- `data-orbit="waiting"` stays until the orbit starts. A wait that never
  ends (no city is ever drawn, a rejected boot, or `ready` with nothing
  drawn and tiles pending for good) shows as `waiting`, never as a link
  without an orbit. A drag, a map zoom or a recentre while waiting cancels
  the start in the view
  (`BuildingView.startOrbit` refuses once the user took the camera).

## Examples

```ts
let bootOrbit: BootOrbit | undefined;
// in the refresh cycle's onMesh, for a full mesh:
forestLayer.dataChanged();
bootOrbit?.cityDrawn();
// at the boot's end:
const boot = Promise.all([loadTerrain(...), refresh()]);
if (orbitSeconds !== undefined) {
  bootOrbit = startOrbitAfterBoot({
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

- `boot-orbit.test.ts`: a boot that resolves without a city keeps waiting
  and starts once one is drawn, once; waiting at once and no start before
  the boot lands even with a city drawn (forests off); after both, a wait
  for drawn forests; the progress read when the boot lands and when a late
  city lands; no start after a rejected boot; the link's cue handed to the
  start.
- `playwright-tests/scene-3d.spec.js`: the orbit's states with the forests
  off (`waiting`, then `running` only after the city build, then `done`)
  and on (`running` only with forest tiles drawn; a drag stops it), and
  `groundswitch=3` switching the ground while the orbit runs.

No test data required.

## With the neighbour ring

`main.ts` tells the orbit `cityDrawn()` only once the ring has settled (the
full mesh of the last ring cell is drawn), so a `perf=1` orbit's frames time
the seven cells rather than their load. With `ring=off` the first full mesh is the whole city.
