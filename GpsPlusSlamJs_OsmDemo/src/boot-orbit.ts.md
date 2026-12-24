# `boot-orbit.ts`

## Purpose

Decides when the link's hands-off orbit (`orbit=<seconds>`) starts: once
the boot has landed and a full city mesh is drawn, then once the forests
are drawn (`forest-settled.ts`). `main.ts` calls it once at the end of the
boot with the boot's promise, and tells it from `onCity` when a full mesh
lands.

## Public API

- `startWoodsOverAfterLoad({ boot, forests, progress, view })` returns a
  `BootOrbit`: once, when the boot has resolved, a full city is drawn and the
  forests are settled, it calls `view.startWoodsOver()`, and then
  `view.repaint()` if that returned true: the forests are thinned, the fresh
  start takes effect at the next frame, and the page may be at rest. With
  nothing thinned that frame would only cost time, over a second in a
  software renderer. Never after a rejected `boot`. `main.ts` calls it
  whether or not the link has an orbit. `FirstLoad` is the type of what both
  functions wait for.
- `startWorldAfterLoad({ boot, forests, progress, world })` returns a
  `BootOrbit`: once all three are done it calls `world.start()`, once. When
  `boot` has settled, rejected too, it calls `world.bootEnded()`: a boot
  without a city starts nothing, and the globe must not wait for that. Only
  with the globe (`world-trial.ts`).
- `orbitBesideGlobe(view, world, waits)`: the orbit's view with the globe.
  Where `waits()` is true at the start, the turn starts only once
  `world.whenDrawn` calls back (the globe is drawn or has failed), because it
  keeps the distance it starts with: with `world=on`, and while a far link's
  camera still waits for the globe. Else it starts at once.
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
- `main.ts` calls `cityDrawn()` in `onCity` for a full mesh, after
  `forestLayer.dataChanged()`, so the forest progress read then is the
  layer's real state for the city's tiles.
- Two failures end the wait for good, for the orbit and for the woods
  governor's fresh start alike; the governor then keeps what it judged from
  the load's frames, and its rests end in their own time:
  - a rejected boot;
  - a rejected worker call for a cell of the ring that is still owed
    (`onFailed` of the city loop in `main.ts`): the loop rests, so the ring
    does not settle and `cityDrawn()` does not come until a later load
    settles it.
- `data-orbit="waiting"` stays until the orbit starts. A wait that never
  ends (no city is ever drawn, a rejected boot, or `ready` with nothing
  drawn and tiles pending for good) shows as `waiting`, never as a link
  without an orbit. A drag, a map zoom or a recentre while waiting cancels
  the start in the view
  (`BuildingView.startOrbit` refuses once the user took the camera).

## Examples

```ts
const afterLoad: BootOrbit[] = [];
// in the refresh cycle's onCity, for a full mesh:
forestLayer.dataChanged();
for (const waiting of afterLoad) waiting.cityDrawn();
// at the boot's end:
const boot = Promise.all([loadTerrain(...), refresh()]);
const firstLoad: FirstLoad = {
  boot,
  forests: forestsSettled,
  progress: () => ({
    state: forestLayer.state,
    tiles: forestLayer.tiles,
    pending: forestLayer.stats().pending,
  }),
};
afterLoad.push(startWoodsOverAfterLoad({ ...firstLoad, view: buildingView }));
if (orbitSeconds !== undefined) {
  afterLoad.push(
    startOrbitAfterBoot({
      ...firstLoad,
      view: buildingView,
      seconds: orbitSeconds,
    }),
  );
}
await boot;
```

## Tests

- `boot-orbit.test.ts`: a boot that resolves without a city keeps waiting
  and starts once one is drawn, once; waiting at once and no start before
  the boot lands even with a city drawn (forests off); after both, a wait
  for drawn forests; the progress read when the boot lands and when a late
  city lands; no start after a rejected boot; the link's cue handed to the
  start; the woods governor started over once after all three and the
  frame asked for after it, no frame without thinned forests, never after a
  rejected boot, and `main.ts`
  handing the view to it; the turn that waits for the globe; the world around the city started once after all
  three, and told of a boot that ends without a city.
- `playwright-tests/woods-perf.spec.js`: the orbit's states with the forests
  off (`waiting`, then `running` only after the city build, then `done`)
  and on (`running` only with forest tiles drawn; a drag stops it), and
  `groundswitch=3` switching the ground while the orbit runs.

No test data required.

## With the neighbour ring

`main.ts` tells the orbit `cityDrawn()` only once the ring has settled (the
full mesh of the last ring cell is drawn), so a `perf=1` orbit's frames time
the seven cells rather than their load. With `ring=off` the first full mesh is the whole city.
