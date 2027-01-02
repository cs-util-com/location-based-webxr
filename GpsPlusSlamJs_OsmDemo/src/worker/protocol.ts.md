# `worker/protocol.ts`

## Purpose

The main-thread ↔ worker contract, expressed as data: one request union, one reply
union, and two runtime guards. No behaviour.

## Public API

- `WorkerCalls` — the map from call kind to `{ request, result }`. **The single
  source of truth**: `WorkerCallKind` is `keyof WorkerCalls`, the client's `call`
  is generic over it, and the worker's `handle` switches on it. Adding a call
  means editing exactly this one type plus the two places the compiler then
  points at.
- `init` may carry `forestDensityPerHa`: the forests' wood density for this
  page (the `forestdensity` knob); absent keeps the library's default.
- `TransferableMesh` - built geometry plus the status-line counters.
- `CityPart` - one map cell's share of it: the geometry without the areas,
  the `cell`, the `buildKey`, the choices it was built with, and its
  `CityPlacement` (`frameOrigin`, `referenceHeightM`), so the page can move an
  old part into the present frame.
- `DrawnCityKeys` - the builds the page draws, sent with every request, and the
  version of the heights its ground has. `DrawnHeights` is the answer when those
  are not the ones the city stands on.
- `CityUpdate` - what a reply changes: at most one `part` or one `failed`
  build, the `cells` of the city in order, how many are still `owed`, and the
  `ground` paint and the border `squares` when their key changed.
  - `failedCells` lists all cells still in view excluded from that order by
    build failures. It is omitted when empty. Only `failed` reports a new error.
- `RegionSlabs` - a pass's areas, each as its tiles (`buildAreaTiles`), with
  their placement; every pass sends them
  and the below-surface outlines, which belong to no part.
- `UpdateResult`, `TerrainResult` - the two compound replies.
  - `TerrainResult.demSourceId` — the worker provider's own `sourceId`
    (`mapterhorn+terrarium`), reported **on the result rather than shared as a
    constant** so the label the AR readout renders can only describe the
    provider that actually sampled the field. Composed, never per-sample —
    see `dem-provider.ts.md`.
  - `TerrainResult.demStats` — a snapshot of the composed provider's
    session-cumulative serving counters (`FallbackProviderStats`: positions
    the primary answered, the fallback filled, and neither). The three raw
    counts rather than a derived percentage: a pct would invent a rounding
    and a 0/0 corner and hide the denominator. Optional, so a fake or an
    older worker degrades to the composed-id-only HUD label.
- `WorkerEnvelope` — what the main thread posts, including `{ kind: 'abort',
target }`.
- `WorkerReply` - `{ id, ok: true, value } | { id, ok: false, message, failedBuild?, stack? }`;
  `failedBuild` (`MeshBuildChoices`) is set only for a failed city build,
  `stack` whenever the worker's error had one.
- `WorkerStep` - `{ id, step }`: a part of a running call's answer that is ready
  before the reply; it settles nothing. `isWorkerStep(value)` guards it and
  refuses a reply. Only `update` has steps: `UpdateStep`, the `snapshot` for the
  flat map, the `scene` (areas, outlines, cells, heights) for the 3D view, or
  both, each at most once. `UpdateResult.slabs` and `underground` are absent
  when a step brought them. `WorkerStepOf<K>` is the step type of a call kind.
- `CityBuildFailure` - `cell`, `message`, `stack?`, `failedBuild`. Part of the
  reply, so the pass still carries its snapshot and the page keeps the map.
- `TransferableMesh.fallbackBuildings` - the buildings not drawn as built
  (`City.fallbackBuildings`), for the status line.
- `MeshBuildChoices` - what the user chose to build (`colourScheme`,
  `inventedRoofs`, `markings`, all required; each later build switch adds its field). `isMeshBuildChoices(value)` guards it and refuses a reply missing any.
- `MeshBuildError` - the error class that carries `failedBuild` in the worker
  and out of the RPC client; `failedBuildOf(error)` reads it back.
- `isWorkerReply(value)`, `isWorkerEnvelope(value)` — guards for the two
  `message` handlers.
- `WorkerNotice` - `{ notice: "downloadStarted" }`,
  `{ notice: "ownCellArrived" }` or
  `{ notice: "ringChanged", ring: RingStatus }`, the
  worker's unsolicited messages. `ringChanged` (never with `ring=off`):
  a neighbour ring cell's data arrived or failed; from the ring's state it
  carries the page knows whether there is a new cell to draw
  (`ring-follow-up.ts`), and the guard refuses the notice without it.
  `ownCellArrived`: a cell the user's place needs, the one they stand in or the
  next one near a border, was missing and can be had now
  ([`own-cell-retry.ts`](own-cell-retry.ts.md)); the page refreshes.
  `downloadStarted`: a tile fetch someone waits on went past the OPFS cache.
  Never posted for a cache hit or a ring warm. It has no `id`, so
  `isWorkerReply` rejects it; `isWorkerNotice(value)` guards it and rejects
  anything carrying an `id`, so a reply with a stray `notice` field is never
  swallowed. The page's loading overlay names a download only after one
  (`loading-announcer.ts`). It is the protocol's one push and exists only for
  live wait state that cannot ride a reply; the terrain flows still answer on
  replies (`meshOutdated`, the `terrainUpgrade` call), because a result the page
  must apply belongs on the call that asked for it.

## Invariants & assumptions

- **Everything here must survive `structuredClone`.** No class instances, no
  functions, no getters. This is a **runtime** contract TypeScript cannot check:
  the failure is either `DataCloneError` or — worse — a value that arrives
  silently stripped of its methods and looks correct until one is called.
  - The sharpest case is `Heightfield`, whose `heightAt` is a method. It does
    **not** cross; `HeightfieldData` does, and `heightfieldFrom` rebuilds the
    sampler. Anything else growing a method has the same problem.
- **Trees cross as `TreePlacement` (ENU), not as scene coordinates.** The ENU→
  scene reflection (`+y` north becomes `-z` north) is a real trap, but
  the package's `packInstances` applies it and is unit-tested where it lives.
  Moving the conversion here would drag it into a module that must not import
  `three`.
- **`CALL_KINDS` is built from a `Record<WorkerCallKind, true>`.** Without
  that, adding a kind to `WorkerCalls` and forgetting the guard produces a
  request the worker silently ignores — i.e. a promise that never settles, not
  a type error. It was a `satisfies WorkerCallKind[]` list until 2026-10-06,
  which checks only that each entry is a kind, not that every kind is there:
  `terrainUpgrade` was missing, so every DEM upgrade was dropped and
  `terrain-cycle.ts`'s upgrade waited forever.
- **Replies are a discriminated result, never a thrown error.** An exception in a
  worker rejects nothing on the main thread. A failure not turned into a message
  is a hung demo, which is strictly worse than a reported one.
- **Three calls run in the worker because their state cannot cross, not because
  they are slow**: `geoEvent` (the affordance index is private inside the
  pipeline and the hill climb reads it through synchronous callbacks),
  `explain` (the provenance map), and `planRoute` (`ObstacleIndex` exposes
  `obstaclesIn` as a **method** and holds `Map`s). Only the finished answer
  crosses in each case.
  - `planRoute` additionally runs **synchronously**, so it delays the next
    `update` — i.e. the publish. The expansion cap in `agent-route.ts` is
    therefore a publish-latency bound as well as a click-freeze bound, and an
    `abort` cannot preempt a route in flight because the search never yields to
    check the signal. A second click queues behind the first; `latest-only.ts`
    keeps the superseded REPLY from being applied, and the worker still pays for
    both searches.
  - `planRoute`'s `frameOrigin` is **required**, unlike the optional one on
    `update`, `terrain` and `cellMesh`. Those default to their own position so a
    caller predating the fixed origin is unchanged; nothing predates this call,
    and a route planned in a frame the scene is not drawn in puts the polyline
    where the agent is not.
  - `planRoute`'s `seenFrom?` marks `to` as a spot on a building or a wall and
    says where it was seen from; the route then ends at its foot on that side
    (`agent-route.ts`). Omitted means `to` is the place itself.

## Examples

```ts
// Adding a call: edit WorkerCalls, then follow the two compile errors.
readonly regions: {
  readonly request: { readonly category: string };
  readonly result: readonly Region[];
};
```

## Tests

`worker-round-trip.test.ts` — the clone contract, using `toStrictEqual`
throughout (`toEqual` ignores object **type**, so a class instance compares equal
to the plain object it clones into, passing for exactly the value that fails).
`rpc-client.test.ts` covers the guards' behaviour on foreign messages.
`protocol.test.ts` checks that `isWorkerEnvelope` accepts every call kind (its
list is a `Record` over the union too, so it cannot fall behind) and rejects
unknown kinds, a missing id and a malformed abort.

## The ground paint

`CityUpdate.ground?: { key, frameOrigin, tint? }` - the land-use tint over all
held cells, sent only when its key is not the one the page draws; without a
`tint` where no ground is drawn. `CityUpdate.paintFailed?` says why it could not
be painted. Cloneable (a typed array, numbers, the palette as an array of plain
objects); COPIED rather than
transferred (about 2 MB at most), see `demo-worker.ts`.

## The border squares

`CityUpdate.squares?: CityPart` - the pedestrian squares that reach over the edge
of a cell's box, all in one part whose `cell` names no cell, because they are
built from every held cell ([`city-builder.ts`](city-builder.ts.md)). Sent only
when its `buildKey` is not the `DrawnCityKeys.squares` of the request; one
without roads replaces squares that are gone. `CityUpdate.squaresFailed?` says
why they could not be built.

## `cityPart`

Asks for one more cell of the city, between two updates.

- Request: the fields of `update`'s that a city build depends on (`position`,
  `frameOrigin`, the choices, `drawn`, `reportMemory`). A separate kind, because
  an `update` fetches, scores and redraws the map.
- Reply: `CityPartReply`, either `{ kind: "busy" }` while an `update` runs, or
  `{ kind: "built", city, buildMs, ring?, memory?, stepTimes? }`. `city` is the `CityUpdate`
  an `update` carries: at most one `part` or one `failed` cell, the `cells` the
  city consists of, and how many are still `owed`.
- `city.failed` of a `cityPart` is a cell nobody asked for just now, so the page
  logs it and names it in the status line; that of an `update` is an error
  message.

## `colourScheme`

- Request: `update.request.colourScheme?` - the scheme's NAME; omitted is the
  default. The worker refuses a name outside the table as that scheme's build
  failure.
- Reply: `CityPart.colourScheme?` - the scheme the part was built in;
  the page's ground, plates and trim follow it, and the dropdown's switch ends
  on it.

## `buildKey` / `drawn`

- Reply: `CityPart.buildKey` - the build's identity
  ([`city-builder.ts`](city-builder.ts.md)).
- Request: `update.request.drawn?` - the keys of what the page draws, absent
  when it draws nothing. The worker builds what differs, so a dropped reply
  never leaves the page on an older build while the worker believes it current.

## `groundTint`

- Request: `update.request.groundTint?` - whether the land-use ground tint is
  painted; omitted means `true`. The page sends `false` while AR runs (AR draws
  no ground plane). It is in the paint's key only, so a change rebuilds no cell.

## The details near the camera

- `CityUpdate.near?` (`{ key, built?, ... }`, `city-near.ts`) - only when the page
  draws another; without `built` the page drops what it has. `nearFailed?` says why it
  could not be built. `DrawnCityKeys.near?` names the drawn one, `nearMs?` its time.

## The exact water

- Request: `update.request.detail?` (`../city-detail.ts`) - the ground of towns
  and the things near the camera; omitted is none.
- Request: `update.request.water?` - whether the page draws the exact water near
  the camera; omitted means `false`.
- `CityUpdate.openWater?: OpenWater` - `built` with the surface's buffers and the
  fountains' jets, and the placement they mean. Only when its `key` is not the
  `DrawnCityKeys.openWater` of the request; without `built` the page drops what
  it has. `CityUpdate.waterFailed?` says why it could not be built.

## `markings`

- Request: `update.request.markings?` - whether the build paints zebra
  crossings and draws the mapped pedestrian areas; omitted means `true`; part
  of the build key.
- Reply: `CityPart.markings?` echoes it (absent means `true`).
- `MeshBuildChoices.markings` names it in every failed build.

## `nightStreets`

- Request: `update.request.nightStreets?` and `cityPart.request.nightStreets?`
  - whether the build brings what is lit at night. Omitted means `false`. Part of
    the build key.
- Reply: each road chunk's `glow` and the part's `streetLights` (x, y, z,
  strength and mapped or invented per light, `buildStreetLights`), also of what
  another part draws, since the page joins them; both absent unless asked for, both
  moved, not copied.

## `tagSoftening`

- Request: `update.request.tagSoftening?` - how far mapped building colours
  are pulled into the look, 0 to 1; omitted means the scheme's own value. It
  comes from the link and never changes in a session, so no reply echoes it.

## `inventedRoofs`

- Request: `update.request.inventedRoofs?` and `planRoute.request.inventedRoofs?`
  - whether buildings without a mapped roof shape get a planned roof; omitted
    means `true`.
- Reply: `CityPart.inventedRoofs?` echoes the choice the part was built
  with (absent means `true`), so the page's switch ends on the durable build.
- `MeshBuildChoices.inventedRoofs` names it in every failed build, the unknown-scheme refusal included (resolved there as the build would: absent is on).
- `TransferableMesh.inventedRoofCount` - how many volumes carry an invented
  pitched roof (`roofIsInvented`), for the status line.

## The neighbour ring

- `init` takes `startAt`, the place of the first `update`: its map cell is
  fetched while the rule sheet is on its way.
- `init` takes `ring?: boolean`; only `true` builds the ring
  (`worker/ring-cells.ts`), and without it no reply carries a `ring`. The
  page sends `true` unless the link says `ring=off` or the browser's data saver
  is on (`ringAtBoot`).
- `init` takes `skipNeighbours?: boolean`: the neighbour cells are not fetched
  into the cache either, except one the scoring near the border needs. The page sends it with the data saver on, unless the
  link asks for the ring.
- `update` takes `reportMemory?: boolean` (the page sends it with `perf=1`).
- `UpdateResult.ring?: RingStatus` (and a `cityPart` reply's) is the ring read
  in the same turn as the plan, so with `city.owed` it says whether all its held
  cells are drawn.
- `UpdateResult.memory?: WorkerMemory` is `{ heap?, indexFeatures,
ringFeatures, meshBuild? }`: `heap` from `performance.memory` where the worker has it
  (`forest-perf.ts` `readHeapMemory`), absent elsewhere, and the features
  the index and the ring hold, which every browser can count. `meshBuild` is
  `{ heapBefore?, heapAfter?, largestReplyBytes }` of the last city build
  ([`build-memory.ts`](build-memory.ts.md)).
- `UpdateResult.stepTimes?: WorkerStepTimes` (and a `cityPart` reply's) is
  `{ terrain?, cells: { built, ms }, paintMs?, waterMs?, cellWrites: { stored, failed,
ms } }`, how long the last terrain load, each cell build, the last ground
  paint and all writes of downloaded map cells to the store took
  ([`worker-times.ts`](worker-times.ts.md)), under the same `reportMemory`.
  `workerTimings` beside it is this one pass's, on every reply.
- Tested in `protocol.test.ts` ("accepts a ring notice with the ring's
  state, and never on a reply").
