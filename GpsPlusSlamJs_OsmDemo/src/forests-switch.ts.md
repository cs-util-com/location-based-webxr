# `forests-switch.ts`

## Purpose

The forests switch in the settings drawer's World section, and the status line's forest tree count. The switch is the shared build-choice switch (`build-choice-switch.ts`), driven by the forest layer (`forest-layer.ts`) instead of a city rebuild. Its busy state, its end on the durable state and its revert on failure are what the async UI rule asks for.

## Public API

- `attachForestsSwitch({ box, status, store, choose, setEnabled, onError })` returns a `ForestsSwitch`:
  - `layerState(state)`: the forest layer's state changed. `ready` ends an "on", and `off` ends an "off".
  - `failed(error)`: a tile's generation failed. It is always passed to `onError`, and it reverts the box only while an "on" is pending.
- `forestTreesNote(count)`: `"N forest trees"`, `"1 forest tree"`, or `""` for none or for a count that is not a positive number.

## Invariants & assumptions

- **The busy label** is "Planting forests..." on the way on and "Removing forests..." on the way off.
- **Off ends at once**, since switching off only frees tiles.
- **The choice lives in the store** (`osm-store.ts` `forests`, `selectForests`, `forestsChanged`). `?forests=off` is a read-only boot override (`url-state.ts`).
- **The status line shows the cached count** (`BuildingView.forestTreesDrawn`), rewritten when the layer's state leaves `loading`.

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

- busy while planting, until the layer is ready;
- off at once;
- a failed planting surfaced and the box reverted;
- a failed tile reported without a revert when nothing waits;
- `forestTreesNote` naming the trees drawn, and nothing for none.

The e2e in `playwright-tests/layers-and-ground.spec.js` ("the forests switch").
