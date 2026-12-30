# `refresh-cycle.ts`

**Purpose.** Run the demo's one async action — fetch, score, publish — and classify its two kinds of failure so only one of them clears the picture.

## Public API

- `createRefreshCycle({ store, actions, worker, onCity, anchors, … })` → `LatestOnly<void>`
  - Reads `position` and `category` from the store at call time.
  - Dispatches `fetchStarted` → (`snapshotReady` | `fetchFailed`), and for a
    failed city build (`city.failed` on the reply) `snapshotReady` then
    `nonFatalError`: the map keeps the pass's snapshot, the 3D view keeps what
    it drew of that cell, and the run ends there. `onCity`
    gets the reply's city all the same, so the other cells go on being built.
    The next refresh tries the failed cell again.
  - Every failure is logged by [`failure-log.ts`](failure-log.ts.md): never with
    its message, a cell or a position.
  - Coalesced through `latestOnly`: at most one run in flight, only the newest waiting intent survives, never rejects.
  - Optional callbacks: `geoidUndulationM` (the datum, read at post time), `onTimings` and `onClickSummary` (the click-path breakdown), and `onBusyChange`.
  - **`onBusyChange(busy)` is the only honest "a refresh is in progress" the demo has**, and the obvious alternative is wrong: this cycle dispatches `fetchStarted` ONCE, above the ring loop, while every ring's `snapshotReady` resets the phase to idle — so `loading.phase` is idle for most of a wait that can run to a minute. Passed straight to `latestOnly`, so it fires on transitions only and a supersession is silent. See `latest-only.ts.md`.
- `renderSafely({ store, actions }, label, draw, isNew?)`: runs one view's draw; on a throw dispatches `nonFatalError` with `"<label>: <message>"` and returns normally. A message for which `isNew` returns false is dropped (absent: every one is reported); [`error-notices.ts`](error-notices.ts.md) gives the filter for the draws that repeat at every pass.
- `isFinalRing(radius)` — whether a snapshot of this radius is the LAST one a refresh will publish. Exported from here rather than computed by callers because this file owns `PROGRESSIVE_RADII`, and "last" must not be able to go stale somewhere else when that list changes. `>=` rather than `===`, so a radius the cycle never scores reads as finished — an unexpected value should be a cosmetic bug, not a permanent "still widening" in the UI.
- **`anchors` is READ, never decided here.** This cycle used to own the scene-anchor decision, and that was a defect: a position change drives three consumers of the frame — the camera pivot, the terrain load and this — and this one runs LAST, so the other two read the outgoing anchor whenever it moved. The holder is advanced once by `main.ts`'s position subscriber and everything downstream reads the same value. A refresh with no position change (a category switch, a layer toggle, the initial load) therefore re-sends the held origin rather than re-deriving one from wherever the user happens to be. See `scene-anchor.ts.md`.
  - This is also why the cycle no longer takes a `declared` flag: the flag belongs to the position change, and so does the decision it feeds.
- Types: `StoreAccess`, `RefreshCycleOptions`. The narrowed worker surface (`RefreshWorker`) is module-private — it exists so `refresh-cycle.test.ts` can drive the cycle without a worker.
- **`onCity` is called BEFORE `snapshotReady` is dispatched**, and the order is load-bearing: the mesh cannot live in the store (`Float32Array` vertex data, which RTK rejects), but the 3D view draws from a snapshot subscription, so a dispatch first would draw the new snapshot against the previous position's buildings. Pinned by its own test, because both orders end in the same final state and only the intermediate frame differs.

- **A pass can publish in steps** (`UpdateStep`): the worker has the areas
  seconds before the houses, and each step is handed on when it comes, under the
  same two guards as the reply (superseded, data failure from outside). The
  snapshot is dispatched once per pass, with whichever message brings it first;
  geometry that comes after it goes to `onCity` and then to the optional
  `redraw()`, which draws the 3D view without the flat map. Before
  each `onCity` the store is told whether houses are still due
  (`housesDueChanged`: true with a step, false with the reply), for the status
  line.

## Invariants & assumptions

- **A data failure and a view failure are different events and get different treatment.** The old `doRefresh` wrapped fetch-and-score _and_ both view renders in one `try`, so an Overpass 429 and a lost WebGL context arrived at the same `catch`. A data failure means nothing new was produced, so anything still drawn is a claim nothing supports — `fetchFailed` clears it. A view failure means the snapshot is valid and the other view drew it correctly — `nonFatalError` leaves it alone. Blanking a correct map because the 3D pane threw is the same class of lie in the other direction.
- **`renderSafely` is also what stops one broken pane from blanking the app.** Store subscribers run synchronously inside `dispatch`, so an exception escaping one would propagate out of the dispatch that fed them all and skip every later subscriber.
- **The cycle takes no position or category on purpose.** A coalesced run may start long after the click that queued it; reading intent from the store at call time means the surviving run always fetches for the _current_ position and category. Capturing them at call time would let a superseded position win — the failure mode `latest-only.ts` exists to prevent, reintroduced one layer up.
- **The error path here is not reachable from a network stub.** `DemoPipeline.update` collects refused tiles into `missingTiles` rather than throwing, so an HTTP 400 produces a successful, empty refresh. Only a fault in the scoring/data step reaches `fetchFailed`, which is why this file's unit tests are the primary proof and the e2e says so in a comment.
- `messageOf` handles a thrown non-`Error`: a rejected fetch can throw anything, and `String(error)` is more useful than `undefined`.
- **The cycle asks for the cell array only when something draws it (round 10, stage B), and reads that PER RING rather than once.** `includeCells` comes from `isLayerEnabled(selectLayers(...), "cells")` inside the loop, so toggling the layer mid-widening takes effect on the next ring instead of being decided by whatever was true when the click landed. This is the same principle as the point above about taking no arguments: intent is read at the moment it is used, not captured. The saving is real — the array clones in a measured 27–35 ms at the cache cap, three times per move, and the `cells` layer is off by default — but it lives entirely in _asking correctly_, so the two directions are unit-tested here rather than left to the pipeline's own test.
- **The cycle publishes once per ring, and every publish sets `loading: idle`.** `PROGRESSIVE_RADII` is `[2, 3, 4, 5, 6]` and `snapshotReady` is `{ ...state, snapshot, loading: IDLE }`, so a subscriber that treats `idle` as "the answer is final" is wrong on every pass but the last. That is not a bug in the reducer — the first ring genuinely IS a usable answer, which is the whole point of W16 — but it means **"is this the last one?" has to be asked of the snapshot's `radius`, never of `loading`**. Before `isFinalRing` existed, the status line presented ring 2's counts exactly as it presents the final ones and the e2e helper inferred the end of widening from 500 ms of status quiescence, which worker contention defeated: one run scored 845 cells where another scored 1692 from the same fixture (F42).
- **The last reply ends the refresh before the page reads the next worker message.** After it the run only draws, dispatches and settles promises, with no timer and no further worker call. So a notice the worker posts after a reply finds either a refresh with a pass still to come or none, and `main.ts` may leave `ownCellArrived` to a running one. An `await` on a later task after the loop would lose that notice.
- **A neighbour cell costs no refresh.** It adds geometry and leaves the scored cells and regions as they are, so [`city-loop.ts`](city-loop.ts.md) brings it between two refreshes, without the busy state, the map or an error message.
- **Only a data failure ends the run, never a notice of another flow.** The run compares `selectDataFailures` with its value at the start: a `fetchFailed` from outside (the worker died) ends it before the reply in flight is published. A `nonFatalError` (a refused location, a failed quest search, a view that threw) sets the same `error` phase but says nothing about the place, so every wider pass still runs. Its message is a toast, which a later snapshot does not erase. A view that throws is drawn again by the next pass, and may report again.

## Examples

```ts
const anchors = createAnchorHolder(start);
const refresh = createRefreshCycle({ store, actions, worker, onCity, anchors });

subscribe(
  (view) => view.position,
  (position) => {
    // THE ANCHOR MOVES FIRST, AND EXACTLY ONCE. Everything below reads the
    // holder, so the camera, the terrain load and the refresh cannot disagree
    // about which frame this position is drawn in.
    anchors.advance(position, { declared });
    buildingView.recentre(enuFrameAt(anchors.origin).toEnu(position));
    // Concurrently, not chained: they are independent work on the same worker,
    // and the worker joins them on the far side (`worker/terrain-gate.ts`).
    void loadTerrain({ centre: position, frameOrigin: anchors.origin });
    void refresh();
  },
);
subscribe(
  (view) => view.category,
  () => void refresh(),
);

subscribe(
  (view) => view.snapshot,
  (snapshot) => {
    renderSafely(access, "map", () => drawMap(snapshot));
    renderSafely(access, "3D view", () => drawScene(snapshot));
  },
);
```

## Tests

`refresh-cycle.test.ts`, against a fake pipeline and a real store - the phase sequence is observable _during_ the fetch (two independent witnesses); intent is read at call time, not captured; overlapping refreshes coalesce to the most recent intent; a data failure clears the snapshot and reports the message; a thrown non-`Error` still reports; the next successful refresh recovers; a notice during the first or a later pass stops nothing, a data failure from outside does; a worker notice right after any pass is followed by a later pass or finds the refresh over; a failed city build keeps the snapshot, reports non-fatally, hands its reply's city on
and is logged with the worker's stack frames and its choices, without its
message; any other failure is logged without its message, its frames kept in
the Firefox and Safari format too; and `renderSafely` reports a view failure **without** discarding the snapshot, does not touch the store on success, reports only what its filter calls new, and lets one failing view fail without stopping the next.

## `onTimings` — the nine-stage breakdown

The cycle measures the two page-side stages and hands the composed breakdown to
a callback.

- **`roundTripMs`** around `worker.call` and **`drawMs`** around the
  `onCity` + dispatch pair, both clocked wholly on this side. The worker
  reports its own total, clocked wholly on that side, and `click-timings.ts`
  derives the clone cost from the difference. **Never a timestamp
  subtraction across the boundary**: a dedicated worker has its own
  `performance.timeOrigin`.
- **`stepDrawMs` is the draw of a pass's steps, apart from `drawMs`**: it lies
  inside `roundTripMs`, and added to it the pass would read longer than it was.
- **`drawMs` covers both the mesh hand-over and the dispatch**, because the
  ordering rule above makes them one indivisible step from the user's point of
  view — the frame the user sees is the one after the pair.
- **Reported after the publish**, so measuring never delays what the user is
  waiting for.
- **A callback, not a `console.info`.** This module is tested without a DOM and
  without a worker; a cycle that printed for itself could not be asserted on.
  `main.ts` wires it to the console, as it already does for `GeoEventStats`.
- **Always computed, even with no listener.** A breakdown that only exists when
  someone is watching is one that is broken when they start watching. The
  composition therefore happens on its own line and only its DELIVERY is
  optional — `onTimings?.(composeClickTimings(…))` would short-circuit the whole
  call expression and compute nothing, which is the opposite of this claim.
- **The click clock opens BEFORE the `fetchStarted` dispatch.** A synchronous
  store dispatch with subscriber renders behind it is a real page-side stage,
  and `pageResidualMs` is the only clock in the instrument that can see page
  time at all — the per-ring algebra cancels it. Opened after the dispatch, as
  it was until the r504 review, that stage was unmeasurable everywhere while
  three documents claimed it was covered.

## The colour scheme

`RefreshCycleOptions.colourScheme?: () => string` is read at POST time, per
ring, like the datum, and sent as `colourScheme`; `main.ts` answers the
default while AR runs. Omitted sends none (the worker's default).
Tested in `refresh-cycle.test.ts`.

`nightStreets?: () => boolean` (the link's `streetlight`) is read and sent alike.
`tagSoftening?: () => number | undefined` (the link's `tagsoft`) is read at
post time and sent as `tagSoftening`; omitted or undefined, the request leaves the field out and the
scheme's own strength holds.

`drawn?: () => DrawnCityKeys` is read at post time too and sent as `drawn`
(`main.ts`: the keys of the parts and the ground paint it draws), so the
worker builds whatever the page lacks.

`groundTint?: () => boolean` is read at post time and sent as `groundTint`;
`main.ts` answers `false` while AR runs, so AR's passes skip the land-use
tint. Omitted sends none (the worker builds the tint). Tested in
`refresh-cycle.test.ts`.

`onBuildFailed?: (failed: MeshBuildChoices) => void` is called with a failed
city build's choices (`failedBuildOf(error)`) BEFORE `fetchFailed` is
dispatched, so the switch can revert its own failed build before the store's
error ends its wait.

## Invented roofs

`inventedRoofs?: () => boolean` is read at post time, like the scheme, and sent
as `inventedRoofs`; omitted, the request leaves the field out and the worker
builds them. `main.ts` answers from the store (AR included). Tested by "sends
whether invented roofs are wanted, read at POST time".

`markings?: () => boolean` (zebras and pedestrian areas) is read and sent the
same way; tested by "sends whether zebras and pedestrian areas are wanted,
read at POST time".

`water?: () => boolean` (the exact water near the camera) likewise; tested by
"sends whether the exact water is wanted". `detail?: () => CityDetail`
(`city-detail.ts`) likewise.

## The neighbour ring and the worker's memory

- A refresh comes before the next cell of the city
  ([`city-loop.ts`](city-loop.ts.md)); that its request is posted first is
  tested here ("is posted before the next cell is asked for").
- `reportMemory?: () => boolean` is read at post time and sent as the
  update's `reportMemory` (the page passes its `perf=1`).
- `onLoadReport?: (report: LoadReport) => void` gets the reply's `ring`,
  `memory` and `stepTimes` after the pass is published and drawn, so a pane attribute set
  there never runs ahead of the drawn city. It is not called when the reply
  carries none of them.
- Tested in `refresh-cycle.test.ts` ("asks for memory only when the page
  does, and reports the ring after the publish", "stays silent when the
  reply carries neither").
