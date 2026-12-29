# `three/forest-layer.ts`

## Purpose

The page side of the forests. It decides which zoom-16 tiles to ask the worker for (`forestTile`, answered by `createForestProvider` in `mesh/forest-provider.ts`), hands each reply to the forest renderer through a `ForestDrawer`, and publishes a settled state that an app's forests switch and its end-to-end tests wait on. It holds no GPU object and no store, so it is tested with a fake client and drawer.

## Public API

- `createForestLayer({ client, drawer, pane, requestRender, farM, nearM, now, onFailure?, onState?, onSettled? })` returns a `ForestLayer`:
  - `state`: `"off"`, `"loading"` or `"ready"`.
  - `tiles`: the tiles held (drawn), as `data-forest-tiles` says.
  - `setEnabled(on)`: the forests switch. Off removes every tile and cancels every request; on asks again for the tiles whose generation failed.
  - `setPaused(paused)`: AR. Hidden, the requests in flight cancelled and no new ones, and the tiles are kept.
  - `setTarget(latLng)`: the camera target. The tiles within `farM` are asked for, nearest first, and the requests the new ring no longer wants are cancelled; a move under 100 m keeps the list.
  - `setFrame(frame)`: a re-anchor, passed to the drawer.
  - `terrainChanged()`: a new heightfield. Every held tile is asked for again, nearest first.
  - `dataChanged()`: new features or a new terrain window. Tiles that answered `not-ready` or `outside-window`, or whose generation failed, are asked for again, and so are the drawn ones the worker called `provisional`.
  - `stats()`: `requests`, `pending`, `generationMs` (the newest 512 built tiles), `firstNearMs` and `cacheBytes`, for an app's perf log.
- `ForestClient`, `ForestDrawer`, `ForestLayerState`, `ForestLayerStats`, `ForestLayerCounts`, `ForestLayerOptions`: the shapes it drives and reports. The client is any object with `forestTile(key, priority, signal)` (an app's worker client).

## Invariants & assumptions

- **`ready` is always reachable.**
  - A tile whose covering fetch cell has not loaded (`not-ready`) counts as pending, not as loading.
  - A tile outside the worker's window (`outside-window`) and a tile whose generation failed are not wanted.
  - They are asked for again only after `dataChanged` (a failed tile also when the switch turns on again), so a cell the user never reached cannot hold the state at `loading`.
- **Off frees and a pause keeps.** The switch off drops the tiles; leaving AR shows the kept tiles again without asking for them.
- **The forest never blanks on new terrain.** Each old tile stays drawn until its re-heighted replacement arrives. While any wanted tile is stale, the state is `loading`.
- **New data can take invented trees away.** A park or cemetery without mapped trees can reach into a map cell still to come. Its drawn tiles are asked for again at each arrival until all its cells are there, and stay drawn meanwhile; no other drawn tile is.
- **A reply can be older than the newest data.** Each request knows the change it was made for. An answer from before a later `dataChanged` that the data can change (`provisional`, `not-ready`, `outside-window`, a failure) is used, but the tile is asked for once more.
- **Held tiles are dropped only 300 m past `farM`**, so camera jitter keeps them. A held tile the worker answers `outside-window` is removed too; every removal asks for a frame.
- **`onSettled(on)`** is called on every update while the forests are as drawn as the switch asks for: `false` while off; `true` once every tile within `nearM` of the target is drawn fresh or answered (pending, not wanted, failed), while the far ring may still be coming, and `true` at once while paused (AR asks nothing until it ends).
- **Pane attributes:** `data-forests` (the state), `data-forest-tiles` (tiles held), `data-forest-pending` (wanted tiles waiting for data) and `data-forest-requests` (tiles asked for since boot). They are set after every change.
- **`onState` fires only on a change**, and `onFailure` once per failed tile. It carries the tiles held and pending at that moment (`ForestLayerCounts`), since `ready` can come with nothing drawn while every tile waits for a cell to load (an app can tell the two apart from the counts).
- **`firstNearMs`** records the clock once, when the drawer accepts the first tile that holds a tree and whose box comes within `nearM` of the first target (`forestTilesAround(target, nearM)`). The tree itself can stand farther away than `nearM`. A tile without trees does not count: nothing could be seen yet. Pending tiles and refusals cannot set the time or delay a neighbour's draw. The value stays undefined if the drawer never receives such a tile from that ring, even if the layer reaches `ready`.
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
  onSettled: (on) => forestsSwitch.settled(on),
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
- A cemetery whose mapped trees come with the next cell: its drawn tile loses the invented ones, no other tile is asked, and none once all its cells are there.
- Replies made before the newest data and delivered after it: the invented trees go all the same, and a tile that was refused or failed is asked for again.
- `ready` is always reachable:
  - a tile over a never-loading cell counted as pending, and drawn later;
  - the tiles held and the pending count carried with each state;
  - never asking for a tile outside the worker's window;
  - a failed tile reported, with the state still settling;
  - settling when a tile's re-heighting after a terrain change fails.
- The first near draw time survives a permanently pending neighbour and later draws. Boot refusals and tiles without trees leave it unmeasured.
- Following the camera:
  - held tiles dropped only past the slack beyond `farM`, and the drop drawn;
  - the requests the new target no longer wants cancelled;
  - the ring kept for moves under 100 m, even where a new ring would differ;
  - a held tile answered `outside-window` removed, and the removal drawn.
- Pause and retry: the requests in flight cancelled on pause; a failed tile asked again when switched off and on.
- Settled for the switch: settled once the near tiles are drawn, before the far ones; at once when off and when switched on while paused.
