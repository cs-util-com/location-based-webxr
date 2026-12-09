# `forest-layer.ts`

## Purpose

The page side of the forests. It decides which zoom-16 tiles to ask the worker for (`forestTile`, `worker/forest-provider.ts`), hands each reply to the library's forest renderer through a `ForestDrawer`, and publishes a settled state that the forests switch and the e2e tests wait on. It holds no GPU object and no store, so it is tested with a fake client and drawer.

## Public API

- `createForestLayer({ client, drawer, pane, requestRender, farM, nearM, now, onFailure?, onState? })` returns a `ForestLayer`:
  - `state`: `"off"`, `"loading"` or `"ready"`.
  - `setEnabled(on)`: the forests switch. Off removes every tile and cancels every request.
  - `setPaused(paused)`: AR. Hidden and no requests, and the tiles are kept.
  - `setTarget(latLng)`: the camera target. The tiles within `farM` are asked for, nearest first; a move under 100 m keeps the list.
  - `setFrame(frame)`: a re-anchor, passed to the drawer.
  - `terrainChanged()`: a new heightfield. Every held tile is asked for again, nearest first.
  - `dataChanged()`: new features or a new terrain window. Tiles that answered `not-ready` or `outside-window` are asked for again.
  - `stats()`: `requests`, `pending`, `generationMs` (the newest 512 built tiles), `firstNearMs` and `cacheBytes`, for the perf log (`forest-perf.ts`).
- `ForestDrawer`, `ForestLayerState`, `ForestLayerStats`: the shapes it drives and reports. The client is any object with `forestTile(key, priority, signal)` (the worker client).

## Invariants & assumptions

- **`ready` is always reachable.**
  - A tile whose covering fetch cell has not loaded (`not-ready`) counts as pending, not as loading.
  - A tile outside the worker's window (`outside-window`) and a tile whose generation failed are not wanted.
  - Either kind is asked for again only after `dataChanged`, so a cell the user never reached cannot hold the state at `loading`.
- **Off frees and a pause keeps.** The switch off drops the tiles; leaving AR shows the kept tiles again without asking for them.
- **The forest never blanks on new terrain.** Each old tile stays drawn until its re-heighted replacement arrives. While any wanted tile is stale, the state is `loading`.
- **Held tiles are dropped only 300 m past `farM`**, so camera jitter keeps them.
- **Pane attributes:** `data-forests` (the state), `data-forest-tiles` (tiles held), `data-forest-pending` (wanted tiles waiting for data) and `data-forest-requests` (tiles asked for since boot). They are set after every change.
- **`onState` fires only on a change**, and `onFailure` once per failed tile.
- **`firstNearMs`** is the clock when every tile within `nearM` of the first target was drawn. A tile that is pending or not wanted does not count as drawn, so the boot's refusals (the worker has no window before its first update) do not stamp it; a near tile that is never drawn leaves it unmeasured.
- **A failed re-ask after a terrain change** leaves the old tile drawn and does not keep the layer `loading`.

## Examples

```ts
const layer = createForestLayer({
  client: workerClient,
  drawer: viewForests.drawer,
  pane: sceneElement,
  requestRender,
  farM: FOREST_FAR_M,
  nearM: knobs.forestNearM,
  now: () => performance.now(),
  onState: (state) => forestsSwitch.layerState(state),
  onFailure: (error) => forestsSwitch.failed(error),
});
layer.setTarget(cameraTarget);
```

## Tests

`forest-layer.test.ts`:

- The switch:
  - nothing drawn and nothing asked for while off, across camera moves;
  - the same tiles brought back, from the cache and rebuilt;
  - `loading`, then `ready`, and the tile count.
- AR and terrain:
  - the pause: hidden, no requests while paused, resumed after;
  - the re-heighting on a terrain change, each old tile kept until it is replaced;
  - a new frame handed to the renderer.
- `ready` is always reachable:
  - a tile over a never-loading cell counted as pending, and drawn later;
  - never asking for a tile outside the worker's window;
  - a failed tile reported, with the state still settling;
  - settling when a tile's re-heighting after a terrain change fails.
- The perf numbers: the first near tiles stamped only once they are drawn.

The e2e in `playwright-tests/layers-and-ground.spec.js` ("the forests switch").
