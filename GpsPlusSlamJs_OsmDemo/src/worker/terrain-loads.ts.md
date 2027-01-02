# `worker/terrain-loads.ts`

## Purpose

The worker's terrain loads: the near heights, the ground beyond them, and the
one later call that brings what came too late. It decides when the held grid is
replaced and whether that asks for a rebuild of the city. Outside
[`demo-worker.ts`](./demo-worker.ts.md) because a test cannot import that file.

## Public API

- `createTerrainLoads(options): TerrainLoads`; `options.rimProvider` is the
  globe's source, beside the globe only.
  - `load(request, signal)`: fetches the heights around `request.centre`, holds
    their grid ([`held-terrain.ts`](./held-terrain.ts.md)) and describes it.
  - `upgrade(request, signal)`: waits for the heights still due for the held
    place, then holds the better grid. It starts no load.
  - `centre`: which position and datum the held grid belongs to, also when the
    grid is empty.
  - `frameOrigin`: the frame origin it was sampled in.
- `TerrainRequest`: the `terrain` request of [`protocol.ts`](./protocol.ts.md).
- `OUTER_WAIT_MS = 300`

## Invariants & assumptions

- **The reply carries the ground levelled** under the water known by then
  (`held.grid`) and its version. The frame's origin is set before the grid is
  held, because the water is found by it.

- **The outer heights are asked at the same moment as the near ones** when the
  request has `outer`, and come in one of three ways:
  - with the first reply, when they are there at most 0.3 s after the near
    ones;
  - with the upgrade of the near heights, when one is due and they are there at
    most 0.3 s after it;
  - as an upgrade of their own.
- **Outer heights that are there are joined at once**, also while better near
  heights are due. On a walk those are due at every step, and without the outer
  ones the far ground would drop to the near square and come back. Until they
  come, the two sources can meet at the near square's edge; the check on that
  edge (`withOuterPart`) decides whether they fit.
- **`upgradePending` is true while either is due**, and the page asks again
  while it is. `upgrade` waits for the near heights first and then at most 0.3 s
  for the outer ones, so a stalled far tile does not hold back better near
  heights. When only the outer ones are due it waits for them. Each tile request
  ends after 45 s, so the calls do too.
- **`heightsMissing` says what did not come at all**, once nothing is due:
  `near` when the ground under the user has no heights, `part` when some of it
  has none and takes the mean of the rest (posts the store holds nothing for,
  or only a mean), `far` when only an outer tile failed. Outer heights that came and do not fit are not missing,
  as another try would bring the same. The page asks again for missing ones
  with a new `load` ([`terrain-cycle.ts`](../terrain-cycle.ts.md)); what is
  held stays held, so that load asks only for the rest. Globe heights missing
  at the rim are not reported.
- **An outer answer that brings nothing asks for no rebuild.** The stamp of the
  heights moves only when the ground now reaches farther or less far than the
  held one. A refused near upgrade does not cost the outer part.
- **A load that brings the held heights again asks for no rebuild** either
  ([`held-terrain.ts`](./held-terrain.ts.md) compares the two grids). With an
  outer part that is every load from inside the same map cell.
- **A new load drops the outer answer of the load before it** and stops its
  downloads; an upgrade that waited for it rejects with `AbortError`.
- **With an outer part the square lies around the user's map cell**
  (`groundCentre` in [`build-window.ts`](./build-window.ts.md)), like the box the
  city is built in: a walk or a tap inside the cell reads the same heights. Its
  centre is the nearest point of a lattice of the outer spacing, fixed in the
  scene's frame, so at most 34 m from the cell's middle. The load keeps the
  user's own place as its name: the gate and the mesh compare that.
- **The zero of the heights is the ground under the user,** not under the
  square's centre: the camera turns round a point at height zero, and on a slope
  the two lie far apart. The zero alone asks for no rebuild. Heights above the
  ellipsoid (`geoidUndulationM`) keep their own zero.
- **No `await` between the abort check and the held grid.** An abort message
  arrives only between turns, so a superseded load cannot write last and leave
  the city on one place's relief and the ground on another's.
- An empty grid is held and named too: a later build must not stand on the
  previous place's relief, nor wait for terrain that will not come.
- A request without `outer` gives exactly the near square, centred on the user.
- **Beside the globe** (`rimProvider`, which the worker's
  `createRimDemProvider` gives only then) the globe's heights at the outer part's rim are read with the outer
  heights, and the two are joined as one: the rim is brought to them
  ([`rim-blend.ts`](./rim-blend.ts.md)) in the same reply, so the city is
  rebuilt once. When the globe's heights fail, the outer part comes without the
  blend. The held grid is the blended one, so everything that stands on it
  agrees with the drawn ground. Without `rimProvider` the heights are exactly
  those without it.

## Examples

```ts
const terrainLoads = createTerrainLoads({
  terrainField,
  demProvider,
  outerProvider: createOuterDemProvider({ store, decodePng }),
  // Beside the globe only.
  rimProvider: createRimDemProvider({ store, decodePng, besideGlobe }),
  held: heldTerrain,
  updatesInFlight: () => updatesInFlight,
  loaded: (times) => workerTimes.terrainLoaded(times),
});
const reply = await terrainLoads.load(request, signal);
// Until a reply has `upgradePending: false`.
if (reply.upgradePending) await terrainLoads.upgrade(request, signal);
```

## Tests

`terrain-loads.test.ts`, on a clock of its own: outer heights 0.2 s late come
with the first reply; 2 s late they come as one upgrade; with a near upgrade
due they are there from the first reply, also when it is refused; on a walk over
two map cells the reach stays and the stamp moves once per place, because each has
a grid of its own; a second load from the same map cell moves nothing; a stalled far
tile does not hold back a near upgrade; failed or unfitting ones ask for
no rebuild; which heights are reported missing; a move drops them; an abandoned load stops and writes nothing; the
centre on the cell and the lattice; the zero under the user on a slope, and none
moved above the ellipsoid; a request without an outer part. Beside the globe: the held grid's rim
at the globe's heights and the near square untouched; the reply's grid is the
held one; failed globe heights leave the outer part unblended; late ones come
with the outer part in one upgrade; without a rim provider nothing is
blended (that the worker gives none away from the globe is
`dem-provider.test.ts`'s).
