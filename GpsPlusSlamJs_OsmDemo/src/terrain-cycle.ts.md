# `terrain-cycle.ts`

**Purpose.** Load the heightfield under a position, coalesced so the terrain and the buildings can never be for two different places.

## Public API

- `createTerrainCycle({ worker, extentM, spacingM, outer?, apply, onFailed, onUpgradeFailed, onHeightsMissing })` → `LatestOnly<TerrainLoad>`
  - Called with `{ centre, frameOrigin }` — where the user is, and where the
    scene's ENU frame is anchored. **TWO values, not one:** they were a single
    `centre` while the frame followed the user, and once the scene got a fixed
    anchor the heightfield kept being sampled in the user's frame while the
    buildings standing on it moved to the scene's — so the ground slid under the
    city by the step distance on every step. `terrain-window.ts` owns what the
    worker then does with the pair.
  - Reports the loaded field through `apply` exactly once per load that is not
    superseded, and once per later answer of it.
  - Takes a new object per load: the same object again counts as a further try.
  - Coalesced through `latestOnly`: at most one load in flight, only the newest waiting position survives, never rejects.
- `interface TerrainState` — `field` (`Heightfield | undefined`; `undefined` means the ground stays flat), `note` (one status-line phrase, never empty), `demSourceId` (which DEM composition sampled the field — the worker provider's `sourceId`, applied atomically with the field for the same reason the note is), `demStats` (which member of that composition actually served, as position counts — the worker's snapshot, optional, applied atomically for the same reason again) and `centreEnu` (where the window was sampled, in the scene’s frame).
  - **`centreEnu` is reported even when `field` is `undefined`**, and that is the point of it being a separate value. The ground plane follows this centre and the plane is FINITE — it reaches `TERRAIN_EXTENT_M` and stops — so one left behind during a DEM outage stops covering the user as soon as they walk past that, and the 5 km re-anchor threshold puts that well inside a single anchor. Raised in review on #269, where the code returned early instead: that fixed the appearance (moving a flat plane is invisible) and missed the coverage.
- `interface TerrainCycleOptions`: `worker` (the narrowed RPC surface), `extentM`, `spacingM`, `outer` (the ground beyond the square, sent with the load and its upgrade; absent asks for the square alone), `apply`, `onFailed` (a load threw) and `onUpgradeFailed` (an upgrade threw, the loaded ground stays), both required, and `onHeightsMissing` (no try is left and the ground under the user has no heights), required too. The SAMPLING is the worker's; this module is the coalescing wrapper around an RPC call, and `apply` receives `HeightfieldData` (not `Heightfield`: `heightAt` is a method and structured clone drops methods silently).

## Invariants & assumptions

- **This exists because it was the demo's ONE un-coalesced async action.** `refresh` went through `latestOnly` from the start; the terrain load did not, and both are driven by the same click. `TerrariumProvider` caches decoded tiles, so a second click can resolve from cache while the first is still fetching — the older load then lands last and wins. The result is the new position's buildings standing on the old position's relief, with a status line confidently reporting the old position's `reliefM`. Nothing about that symptom points at concurrency, which is exactly why it needs a structural guarantee rather than care.
  - Latest-wins rather than a lock, for the reason `latest-only.ts` gives: refusing a click while a fetch is open would make the map feel broken. The intermediate load is what gets dropped, never the user's final intent.
  - The guarantee is asserted as "only one load is ever open", not as "the stale write is discarded". With one load open at a time the out-of-order interleaving is unrepresentable, which is a stronger property than filtering it after the fact — and it also stops the middle of a click burst from costing DEM requests for ground nobody will see.
- **`apply` reports everything at once, on purpose.** The caller updates four things together — the field the 3D view stands on, its own copy for the next `drawScene`, the status-line note, and the attribution — and they must move as a unit or the screen says one thing while it draws another.
- **`field: undefined` is never a zero heightfield.** `hasData: false` means the ground stays FLAT, not at sea level: a hole shaped exactly like the DEM outage reads as terrain rather than as a failure, and buries the buildings standing in it. `heightfield.ts` makes the same point at more length.
- **The note always says something.** `terrain ±N m` (plus `(missing/total samples missing)` when posts were filled) or `terrain unavailable — ground is flat`. The relief is the one number distinguishing "loaded, and this place is flat" from "did not load" — two facts that render identically.
- **Never rejects.** `buildHeightfield` already swallows a provider failure into a flat field, and anything else goes to `onFailed` or `onUpgradeFailed`. A DEM outage costs the relief, not the 3D view.
- **An error is reported, and the old ground stays.** `onFailed` is told of a load that threw and `onUpgradeFailed` of an upgrade, so the page can say that only the finer ground is missing. Neither is told of a superseded one. The worker refuses an upgrade that a newer load overtook, and that refusal is a plain error on a signal nobody aborted, so it is told apart by the load it belongs to.

- **Missing heights are asked for again while the page is open**
  ([`late-heights.test.ts`](./late-heights.test.ts) has the whole course):
  - An answer that comes within its request's limit (45 s) is applied as an
    upgrade. The page draws flat ground after 12 s without one.
  - When nothing is due any more and the reply says `heightsMissing`, the same
    place is loaded again after 30, 60 and 120 s (`RETRY_PAUSES_MS`), counted
    from the end of the last try. So a place without any answer is asked for at
    0, 75, 180 and 345 s, and given up at 390 s.
  - An upgrade that fails without being overtaken ends the load like a last
    reply: it is reported to `onUpgradeFailed`, and the tries go on with the
    last reply's `heightsMissing`. A reply with an upgrade pending names none,
    so one without ground counts as missing the near heights (`"near"`), one
    with ground as missing a part (`"part"`): asked for again, never noticed.
    A reply with nothing pending that names none (drawing it threw) lacks
    nothing: no try.
  - A new load ends the old place's tries and starts its own. Nothing is `busy`
    during a pause.
  - A further try's reply without ground is not applied, as every `apply`
    redraws the city. Each reply with ground is, also when only a part of it
    is new or nothing: the worker builds on its new grid from then on, and
    the reply's `meshOutdated` is what lets the standing city follow.
  - `onHeightsMissing` is told once, after the last try, and only when the
    ground under the user has no heights at all: its notice says that the
    ground is flat. A part of that ground, or land farther out, is asked for
    again in silence: a tile over open sea may not exist.
  - A load that threw is not asked for again; `onFailed` has it.
  - Known limit: AWS alone answering after more than its 8 s is not used.

## Examples

```ts
const loadTerrain = createTerrainCycle({
  worker,
  extentM: TERRAIN_EXTENT_M,
  spacingM: 12,
  apply: ({ field, note, centreEnu, demSourceId }) => {
    terrain = field === undefined ? undefined : heightfieldFrom(field);
    terrainNote = note;
    // `centreEnu` is passed separately because it is reported even for a FAILED
    // load: the plane still has to move to where the window was asked for, or a
    // walk during a DEM outage leaves the user off the edge of a flat plane.
    buildingView.setTerrain(terrain, centreEnu);
  },
  onFailed: (error) => reportFailure("terrain", error, notify),
  onUpgradeFailed: (error) =>
    reportFailure("loading the finer ground", error, notify),
  onHeightsMissing: () => notify(HEIGHTS_MISSING_NOTICE),
});

subscribe(
  (view) => view.position,
  (position) => {
    // BOTH AT ONCE, never chained. They are independent work on the same worker
    // and the worker joins them on the far side (`worker/terrain-gate.ts`), so
    // `.finally(() => refresh())` would be pure added latency.
    void loadTerrain({ centre: position, frameOrigin: anchors.origin });
    void refresh();
  },
);
```

## Tests

`terrain-cycle.test.ts`, against a provider whose every call the test holds open — the newest position wins even when an older load would have resolved later (only one load is ever in flight); the middle of a three-click burst is dropped; a DEM outage reports flat with an explicit note rather than sea level; the relief and missing-sample counts reach the note; and a rejecting provider still resolves with a flat field.

Plus a load and an upgrade that throw (each reported to its own callback, nothing applied), an upgrade refused because a newer load overtook it (silent, and the old place is never loaded again), and a complete upgrade whose drawing throws (reported, no further try).

`late-heights.test.ts` runs the cycle over the worker's real load and height sources, with only the network, the decoder and the clock faked: every tile 5 to 44 s late, outages that end, no answer at all, an upgrade that fails after a flat first reply (the ground comes later, or never) or over real ground (asked again, no notice, also when every upgrade fails), a move during a pause, only the far land missing, and near tiles that come at different times, from one source only, or not at all.

Plus the frame-forwarding pair: `centre` and `frameOrigin` reach the worker as DISTINCT values (Cologne against Bonn, ~26 km apart, so a drop or a swap is unmissable), and the window centre still reaches `apply` when the DEM produced nothing. The rest of the file deliberately holds the two equal, it is about ordering, which is precisely why that hole existed: with one value, dropping or swapping the pair changed nothing any assertion could see.

That a FAILED load then moves the ground plane is the e2e’s (“keeps the ground under the user even when the terrain fails to load”, driven by `stubNetwork`’s `failTerrain`), since neither the worker nor `BuildingView` can be constructed in a unit test.

Related: `latest-only.ts.md` (the coalescing contract), `refresh-cycle.ts.md` (the other half of the same click), `heightfield.ts.md` (what a field is and why it is relative).

## Collecting the DEM race's better answer (2026-08-19)

`createTerrainCycle` now owns a **second `latestOnly` cycle** that issues the
`terrainUpgrade` RPC.

**Why the page has to ask at all.** The preferred DEM settles after the
`terrain` reply was built, and the worker protocol only sends replies
keyed on `id` — `isWorkerReply` rejects anything without an `id`/`ok` pair.
Its one unsolicited worker-to-page message, `WorkerNotice`, carries live wait
state only (a download starting mid-call) and settles nothing, so it is not a
channel for a result the page must apply. Widening it for the upgrade would be
real protocol surface for one boolean. Instead
the reply carries `upgradePending`, and the page asks.

**If that trigger is ever lost, nothing else fails.** The map still shows
terrain, the provider tests still pass, the worker still applies the better
heights internally — and the user permanently sees the coarse ones. It has its
own tests for that reason.

**Why a separate cycle.** The upgrade call waits for the preferred source, which
was measured at up to 21.7 s per tile. Run inside the load cycle it would hold
that cycle `busy` for the whole wait, delaying the next position's terrain and
making every readout keyed on `busy` claim the view is still loading long after
it finished. A new load does not abort it, because each cycle has its own
controller: the upgrade compares its load with the current one and drops its
reply when they differ.

**It asks again while the upgrade's own reply says `upgradePending`.** Better
near heights come without waiting for a stalled far tile, so the far heights can
follow with a later reply.

The upgrade reply is the SAME shape as `terrain`'s, so `apply` — including the
`meshOutdated` rebuild — is reused rather than duplicated.
