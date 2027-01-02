# `osm-store.ts`

**Purpose.** Build the demo's single Redux store, bind the framework's generic OSM slice to `DemoSnapshot`, and hand out a change-only subscriber the views are driven from.

## Public API

- `createDemoStore({ start, category })` → `{ store, actions, subscribe, onDataFailed }`
  - `initialGroundMode` (optional) - the ground mode the slice is seeded
    with, from the link's `?ground=` (`groundModeAtBoot` in
    `url-state.ts`); `DEFAULT_GROUND_MODE` when absent. A seed, not a change
    dispatched after boot, so the default ground is never built first.
  - `store` — the framework's `createSlamAppStore`, with this demo's slice mounted at `osmView` via `extraReducers`. It therefore also carries the library's `gpsData`, `gpsElements`, `arElements`, `recording`, `tracking` and `trackingQuality` slices, which AR mode reads and the demo never writes.
  - `actions`: the slice's action creators (`positionChanged`, `categoryChanged`, `showBelowThresholdChanged`, `cellSelected`, `fetchStarted`, `scoringStarted`, `snapshotReady`, `fetchFailed`, `nonFatalError`).
  - `subscribe(select, onChange)` — calls `onChange(current, previous)` only when `select`'s result changes by **reference**. Returns an unsubscribe function.
  - `onDataFailed(onFailed)` - calls `onFailed` on every `fetchFailed`, and never on a notice (`nonFatalError`). Returns an unsubscribe function.
- `selectDataFailures(state)` - how often the data step has failed (`DemoRootState.dataFailures`). The slice's `error` phase is shared with every notice of another flow, so whoever must stop only on a data failure reads this count, not the phase.
- `housesDueChanged(due)`, `selectHousesDue(state)`: whether the areas are drawn and their houses still being built. The refresh cycle writes it with every part of a pass that brings geometry; `fetchFailed` and `placeChanged` clear it, because both take the drawn areas away. The status line reads it.
- `selectOsmView(state)` — the slice state from the root. The one place the mount key is named.
- `summariseSnapshot(state)` — passed to the factory as `devToolsStateSanitizer`, which COMPOSES it with the framework's own sanitizer rather than replacing it. Also exported for its test.
- Types: `DemoRootState`, `CreateDemoStoreOptions`, `DemoStore`.

## Invariants & assumptions

- **The snapshot is excluded from RTK's serialisability scan on BOTH sides.** The middleware walks the dispatched action _and_ the resulting state, so `ignoredPaths: ["osmView.snapshot"]` alone left the ~931-cell payload of `snapshotReady` still being scanned on every refresh, half the cost, silently. The action that carries a snapshot (`snapshotReady`) is excluded by **type**, taken from the action creator rather than spelled out, so renaming the slice cannot quietly stop it matching. The guarantee this gives up is recovered in **`demo-pipeline.test.ts`**, which fails a gate rather than printing a `console.error` (the channel `serializableCheck` actually reports through, which is why the surviving store test spies on `error`).
  - **Not in `osm-store.test.ts`.** The round-trip assertion lived there for one commit before moving. A fixture written next to its own assertion proves only that the fixture is serialisable; the guard has to drive the real producer, which is where it now lives.
- **Nothing non-serialisable goes in the store.** RTK's default middleware throws on non-serialisable state in development. `CellScore.contributors` is a plain `Record` rather than a `Map` for exactly this reason; the merged `OsmFeature` map is a `Map` and therefore stays in `DemoPipeline`, where it is also cheapest to keep.
  - The store test that dispatches a real `DemoSnapshot` and asserts nothing was logged does **not** support this bullet for the snapshot — both exclusions above close that channel, so a `Map` in the snapshot produces zero `console.error` calls and the assertion would pass regardless. It still earns its place for the rest of the state, which is scanned.
- **`subscribe` compares by reference, never deeply.** Every producer returns a fresh object per refresh and the same object otherwise, so `!==` is both correct and free. Deep-comparing ~931 cells to decide whether to redraw them would cost more than the redraw.
- **Views do not import this module.** Each view keeps a plain `render(...)` taking the data it draws; `main.ts` subscribes and calls them. A view that imported the store would be untestable without one, and the seam that makes "is the data wrong or the drawing wrong?" answerable is the same seam that makes the views mockable.
- **`createSlamAppStore`, not a plain `configureStore` — since AR milestone 1.** AR reads framework GPS state (`selectZeroReference` for the origin, the alignment matrix for the world group), and neither exists in a store holding only this demo's view slice.
  - **This entry used to say switching was "a one-line change… the slice is identical either way", and that was wrong for a year.** The slice is; the MIDDLEWARE was not. The factory hardcoded its dev-check exemptions and its devtools sanitizers, so a naive migration reintroduced the measured 71 ms snapshot walk — twice, through two different channels. Both now have additive consumer hooks (`serializableIgnoredPaths`/`serializableIgnoredActions`/`immutableIgnoredPaths`, and `devToolsStateSanitizer`), and each is APPENDED or COMPOSED rather than substituted.
  - Nothing is persisted: the demo passes `NullStorageBackend` because it records nothing, and a real backend would start writing GPS actions to OPFS unasked.
  - Store construction now runs `validateLicenseKey`, the same exposure the framework's other five consumers already carry.
- `summariseSnapshot` must never throw — devtools sanitises state the developer may not know is being inspected, and an exception there takes the whole app down. It tolerates a missing slice and a missing snapshot.

## Examples

```ts
const { store, actions, subscribe } = createDemoStore({
  start: { lat: 50.9413, lng: 6.9583 },
  category: "walkable",
});

subscribe(
  (view) => view.snapshot,
  (snapshot) => {
    if (snapshot === undefined) mapView.clear();
    else
      mapView.render(
        snapshot.cells,
        snapshot.regions,
        "walkable",
        snapshot.threshold,
      );
  },
);

store.dispatch(actions.positionChanged({ lat: 50.94, lng: 6.95 }));
```

## Tests

`osm-store.test.ts`: the slice is mounted where the selectors look; dispatching a real `DemoSnapshot` logs nothing for the rest of the state (**not** a guard on the snapshot itself, see the invariant above); `subscribe` fires only on change, fires with `undefined` when a failed fetch clears the snapshot, and stops after unsubscribing; `onDataFailed` fires on each data failure and never on a notice; `summariseSnapshot` replaces the cells with a count and tolerates an empty state; the ground mode is the default or the `initialGroundMode` given.

The framework slice's own behaviour (the `fetchFailed` / `nonFatalError` split, the JSON round-trip) is tested in `GpsPlusSlamJs_AppFramework/src/state/osm-view-slice.{test,property.test}.ts` and deliberately not re-tested here.

## The noon look

- `DemoRootState.noonLook` - whether a high sun is drawn with the calmer look
  (`noon-look.ts`) or the bright one. Boots from
  `CreateDemoStoreOptions.noonLook` (default `true`; `main.ts` passes the link's
  `?noon=bright` as `false`).
- `noonLookChanged(on)`, ignored for a non-boolean payload, and
  `selectNoonLook(state)`.

## Ambient occlusion

- `DemoRootState.ambientOcclusion` - whether the 3D view multiplies ambient
  occlusion onto its frame (the light dialog's checkbox). Starts at
  `CreateDemoStoreOptions.ambientOcclusion` (default `true`; `main.ts` passes
  `false` for `?ao=off`). A view setting, not a build input and not part of
  the light link: switching it redraws one frame and rebuilds nothing.
- `ambientOcclusionChanged(on)` - its one action; a non-boolean payload is
  ignored.
- `selectAmbientOcclusion(state)`.

## Building shadows

- `DemoRootState.cityShadows` - the user's CHOICE for the building shadows:
  `off`, `auto`, `low`, `phone` or `high` (`ShadowChoice`). Starts at
  `CreateDemoStoreOptions.cityShadows` (default `off`; `main.ts` passes the
  link's `?cityShadows=`). A view setting like the AO.
- `cityShadowsChanged(choice)` - its one action; a payload that is not a
  choice is ignored.
- `selectCityShadows(state)`, and `selectEffectiveShadowTier(state,
deviceClass)`: the tier in effect through the framework's
  `effectiveShadowTier` (`auto` takes the device class's tier, which may be
  `off`). The rule is the framework's; the slice is the demo's.

## The colour scheme

- `DemoRootState.colourScheme` - the chosen scheme, a demo-owned reducer beside
  the framework's `osmView` (the framework is published and must not name the
  demo's looks). Starts at `CreateDemoStoreOptions.colourScheme` (the link's)
  or the default.
- `colourSchemeChanged(name)` - its one action; a payload outside the table is
  ignored, so nothing but a table name reaches the worker's build key.
- `selectColourScheme(state)`.
- Tested in `osm-store.test.ts`.

## Invented roofs

- `DemoRootState.inventedRoofs` - whether buildings without a mapped roof shape
  get a planned roof. Starts at `CreateDemoStoreOptions.inventedRoofs` (default
  `true`; `main.ts` passes `false` for `?roofs=off`).
- `CreateDemoStoreOptions.initialLayers` - the layer switches at boot;
  `DEFAULT_LAYERS` when absent. `main.ts` passes the defaults with
  `furniture` off for `?furniture=off`, so the link sets the boot state rather
  than a toggle after boot.
- `inventedRoofsChanged(on)` - its one action; a non-boolean payload is ignored.
- `DemoRootState.markings` - whether the city paints zebra crossings and draws
  the mapped pedestrian areas. Starts at `CreateDemoStoreOptions.markings`
  (default `true`; `false` for `?markings=off`). `markingsChanged(on)` is its
  action (a non-boolean payload is ignored), `selectMarkings` its selector;
  both choices share one reducer factory.
- `DemoRootState.forests` - whether the forests are drawn (the World
  section's switch, `forests-switch.ts`). Starts at
  `CreateDemoStoreOptions.forests` (default `true`; `false` for
  `?forests=off`). `forestsChanged(on)` is its action (a non-boolean payload
  is ignored, the same reducer factory), `selectForests` its selector. Not a
  build choice: the forest tiles come from their own worker calls, so the
  switch shows or frees them without rebuilding the city.
- `selectInventedRoofs(state)`.

## The live weather

- `DemoRootState.weather` - the live weather's state (`live-weather.ts`):
  `{status: "idle" | "loading" | "ready" | "failed", hour}`, `idle` and never
  touched without `weather=live`. Mounted with `liveWeatherReducer`; the
  rig reads it through `selectWeatherLook`.

## The time-of-day blend

`colourScheme` holds a `LookChoice` (`look-choice.ts`): a scheme or
`"timeofday"`. The reducer accepts only `isLookChoice` values.

- **`sun`** (`SunState`, `{instantMs, place}`): where and when the sun is.
  `createDemoStore({sun})` sets the boot sun (default: instant 0 at the
  start), `RangeError` for a non-finite instant or a place off the globe.
  `sunMoved(instantMs)` moves it in time, `sunPlaceMoved(place, instantMs)`
  to a new place (a re-anchor); the reducer ignores an invalid payload and
  keeps the state's reference for an unchanged sun. `selectSun(state)`.
- **`sunDriver`** (`SunDriverKind`: `"none"`, `"clock"` or
  `"timelapse"`): which driver moves the sun, `"none"` at boot.
  `sunDriverChanged(kind)` sets it (an unknown kind is ignored);
  `selectSunDriver(state)`. The sun follower (`sun-follow.ts`) writes it
  when a driver starts or stops; the driver itself is a resource there.
- **`lookWeightsOverride`**: the `?lookWeights=` pin, a constant of the
  boot (`createDemoStore({lookWeightsOverride})`, `RangeError` unless one
  finite value >= 0 per look), null by default.
- **`paintedEvening`**: the sun heights over which the painted light leaves
  (`?paintevening=`), a constant of the boot
  (`createDemoStore({paintedEvening})`, `RangeError` for one
  `isPaintedEvening` refuses), `PAINTED_EVENING` by default.
- **`selectPaintedWeight(state)`**: the painted light's share at the sun's
  height (`paintedWeightAt`), or the day look's weight where the link pins
  the look weights.
- **`selectLookWeights(state)`**: the pin, else `lookWeightsAt` of the
  sun's elevation and limb (`look-driver.ts`). Memoised by hand on the sun
  and the pin, and an equal result keeps the previous reference, so a sun
  step inside a plateau (all golden, all blue) recolours nothing. Always
  defined: whether the view uses it is the drawn mesh's scheme.
