# `forests-switch.ts`

## Purpose

The forests switch in the settings drawer's World section, and the status line's forest tree count. The switch is the shared build-choice switch (`build-choice-switch.ts`), driven by the forest layer (osm-h3's `createForestLayer`) instead of a city rebuild. Its busy state, its end on the durable state and its revert on failure are what the async UI rule asks for.

## Public API

- `attachForestsSwitch({ box, status, store, choose, setEnabled, onError })` returns a `ForestsSwitch`:
  - `settled(on)`: the forest layer settled (`ForestLayerOptions.onSettled`). An "on" ends once the trees around the view are drawn, not the whole far ring, or at once while AR pauses the layer; an "off" ends at once.
  - `failed(error)`: a tile's generation failed. It is always passed to `onError`, and it reverts the box only while an "on" is pending.
- `createTreeCountFollower({ count, write, delayMs, schedule })` returns the call made on every tile landing or leaving: the status line is rewritten at most once per `delayMs`, and only when `count()` changed.
- `forestTreesNote(count)`: `"N forest trees"`, `"1 forest tree"`, or `""` for none or for a count that is not a positive number.

## Invariants & assumptions

- **The busy label** is "Planting forests..." on the way on and "Removing forests..." on the way off.
- **Off ends at once**, since switching off only frees tiles.
- **The choice lives in the store** (`osm-store.ts` `forests`, `selectForests`, `forestsChanged`). `?forests=off` is a read-only boot override (`url-state.ts`).
- **The status line shows the cached count** (`BuildingView.forestTreesDrawn`), rewritten when the layer's state leaves `loading` and, through the follower, within 250 ms of a tile landing or leaving.

## Examples

```ts
const forestsSwitch = attachForestsSwitch({
  box: document.querySelector("#forests")!,
  status: forestsStatus,
  store: forestSwitchState, // selected() is selectForests
  choose: (on) => store.dispatch(forestsChanged(on)),
  setEnabled: (on) => forestLayer.setEnabled(on),
  onError: (error) => toast.show(`forests: ${String(error)}`),
});
```

## Tests

`forests-switch.test.ts`:

- busy while planting, until the layer has settled on;
- off at once;
- a failed planting surfaced and the box reverted;
- a failed tile reported without a revert when nothing waits;
- a click made while the real layer is paused settles at once;
- the tree count follower writing at most once per delay, and only on a change;
- `forestTreesNote` naming the trees drawn, and nothing for none.

The e2e in `playwright-tests/layers-and-ground.spec.js` ("the forests switch").
