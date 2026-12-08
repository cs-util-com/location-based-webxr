# revisit-tile-placement.ts

## Purpose

Wraps a `RevisitCorrectionRegistry` and an optional AR-space placement hook (`arSpacePlaced`) into one `{ onPlaced, dispose }` contract shared by live AR (`ar/wire-revisit-correction.ts`) and desktop replay (`replay/replay-mode.ts`). Both hand it the frame tiles and the fused GPS markers.

## Public API

- `createRevisitTilePlacement(registry, arSpacePlaced?)`: returns a `RevisitTilePlacement`:
  - `onPlaced(object, capturedAt?)`: registers dated tiles with `registry.register(object, capturedAt)`. Undated tiles, tiles after `dispose()`, and tiles that `registry.register` rejects fall back to `arSpacePlaced?.(object, capturedAt)` directly. A rejection logs one warning per wiring.
  - `dispose()`: idempotently marks the wrapper disposed and calls `registry.dispose()`.
- `TilePlacedHook`, `RevisitTilePlacement`: exported types.

## Invariants & assumptions

- When `registry.register` succeeds, the registry itself invokes `arSpacePlaced` once; this wrapper must not invoke it a second time.
- When `registry.register` throws, nothing was registered and the registry did not invoke `arSpacePlaced`, so the catch block invokes `arSpacePlaced` once.
- After `dispose()`, `registry.register` is never called again and `registry.dispose()` is called at most once.

## Examples

```ts
const placement = createRevisitTilePlacement(registry, arSpacePlaced);
placement.onPlaced(tileMesh, capturedAt);
placement.dispose();
```

## Tests

- Unit tests: [revisit-tile-placement.test.ts](revisit-tile-placement.test.ts) covering dated registration without double-calling `arSpacePlaced`, undated fallback, throw fallback warning once for two rejected tiles, and idempotent `dispose()` forwarding after teardown.
