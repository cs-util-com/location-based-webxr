# revisit-correction-registry.ts

## Purpose

Re-places session-placed scene objects when a new revisit correction of the raw odometry arrives (the library's `revisitCorrectionReceived` action, read with `getRevisitCorrection`). It reads the correction from the store only, so a replayed correction places content exactly as its live session did (tested at the store and registry level). **Live only today:** only the RecorderApp's live AR session wires it; no replay path does yet.

## Public API

- `createRevisitCorrectionRegistry({ group, source?, onPlaced? })`: `group` is the node whose local space is the odometry frame (`arWorldGroup`); `source` picks the producer (`'live'` by default); `onPlaced(object, t1)` is called after every write the registry makes to an object (the AR-space correction's hook; see below). `TypeError` for a non-`Object3D` group.
- `registry.register(object, t1)`: register a descendant of `group` with its current local transform as its raw pose at `t1` (capture clock, epoch ms, the clock of the correction's node times). Registering again restarts it from its current transform. With a correction already in force the object is placed at once. When that correction's segment starts after `t1`, the object is placed once by the finished segment that holds `t1` (if any; see Segments) and not registered; with no such segment it is left as it is and not registered. `onPlaced` is called exactly once per `register` (by the placement, or for the app's own raw write when nothing was placed). `TypeError` for a non-object; `RangeError` for a non-finite `t1`, an object not under `group` or a parent chain that is not a similarity. Nothing changes when it throws.
- `registry.unregister(object)`, `registry.has(object)`, `registry.size`.
- `registry.lastApplied`: `{ generation, segment, moved }` of the last correction applied (`moved`: the objects placed; frozen ones and ones an older segment's correction leaves as they are are not counted), `null` before the first. The Recorder's `revisit-switch` note reads it.
- `registry.attach(store)`: follow a store (`getState`, `subscribe`); a store attached before is detached and every object frozen; the correction the store holds now is applied. Returns the detach function; a stale detach does nothing.
- `registry.reset()`: freeze and unregister every object; corrections of the segments seen so far are ignored from now on.
- `registry.dispose()`: freeze everything and detach.
- `RevisitCorrectionRegistry`, `RootWithRevisitCorrection`: the types.
- `selectRevisitCorrection(state, source?)`: the library's `getRevisitCorrection`, typed for a root that holds only `gpsData`.

## Invariants & assumptions

- **The target:** `local := P^-1 * B * C_now^-1 * C(t1) * B^-1 * P * x`, with `x` the local transform at registration, `P` the parent-to-group transform read at apply time (`parentToGroupOf`), `B` the raw WebXR to group basis (`WEBXR_TO_NUE` from `webxr-nue-basis.ts`), `C(t1)` the library's map for a pose at `t1` (`getRevisitCorrectionAt`: the segment's own correction for the newest segment, a finished segment's last correction chained to the later ones before it), and `C_now` the latest correction's map at its last node. `C_now^-1 * C(t1)` is the library's `getRevisitCorrectionInRawFrameAt`, read without its switch. Where the library has no map (null), the raw `x` is written back. Between two nodes the library's map blends two rigid maps and is not rigid, so `C(t1)` is applied to the object's origin (`correctPosition`) and to its orientation (`correctRotation`): exact where the object sits. `C_now` at the last node is rigid.
- **One assignment per object in the store listener:** the switch lands in the dispatch, in one frame. The target is computed from the stored `x` each time, so corrections never accumulate. An object placed at or after the last node maps through `C_now^-1 * C_now` and stays where it is.
- **The scale is kept** from registration; `matrix` is written too when `matrixAutoUpdate` is off.
- **Segments:** a segment starts at its correction's `segmentStartT` (else its first node). An object joins the segment of the first correction that starts at or before its `t1`. A correction of a newer segment that starts after an object's `t1` freezes the objects of older segments (they keep their segment's last placement); an object of an older segment whose `t1` lies in the new segment joins it. A correction of an older segment than the one an object follows leaves it unmoved.
- **Placed after its segment finished:** a producer's own reset (a pose jump it saw) starts a new segment without moving the raw frame; the library keeps the finished segment's last correction (`gpsData.revisitFinishedCorrections`). An object registered, or still unjoined, when a correction of a later segment is in force and whose `t1` lies in a finished segment (one not older than the last reset) is placed once by `C(t1)` and not held, as the alignment solve maps its pairs. One whose `t1` lies before every segment is frozen (there is no map for it).
- **Frame moves freeze:** a change of `selectOdometryFrameMoves` (a segmenting action or a reference-space reset), a store swap, `reset()` and `dispose()` unregister every object at its current transform, because its raw `x` lives in a frame that moved. Corrections of the segments seen before are then ignored (`minSegment`), so a correction the store still holds never reaches content placed after the move. With an `onPlaced` hook, a relocalization (counted by `selectArSpaceObservations`) is not a freezing move: the objects stay registered in the raw frame, and the hook applies the jump on top of each write.
- **A dropped correction (`null`) moves nothing.**
- **Never throws out of a dispatch:** a failure for one object freezes that object with one logged error; a failure of the whole sync is logged and skipped. With the library's licence not activated its selectors throw, so the objects stay at their raw pose.
- **Composes with the AR-space correction registry:** it writes the local transform as the app would and claims no pose (`pose-committer.ts`), because the AR-space correction holds the same frame tiles. With that registry's `onPlaced` hook (untrack, then track with `capturedAt: t1`), every write is dated, so a relocalization after `t1` is applied on top of the revisit placement, and a later revisit correction re-places the tile with the jump still applied. The hook is called once per write, never twice (that registry's hook is not idempotent), and its errors are logged, never thrown. Without the hook, a relocalization freezes the object here in the same dispatch in which that registry bakes the jump in, so a later revisit correction never writes the stale raw pose back over the bake.
- **Work only on a change:** objects are written, and the hook called, only when the correction, a freezing frame move or a store changes; an unrelated dispatch (every recorded pose) does nothing but compare two references.
- **Imperative state outside the store:** the entries are about three.js objects (a side table keyed by object); the correction itself comes from the store's selector. The `removed` event unregisters an object taken out of the scene.
- One `RevisitCorrection` info line per applied correction: generation, segment, objects re-placed and the time it took.

## Examples

```ts
const registry = createRevisitCorrectionRegistry({
  group: arWorldGroup,
  // The AR-space correction's hook, so a relocalization stays applied.
  onPlaced: (object, t1) => {
    arCorrection.untrack(object);
    arCorrection.track(object, { capturedAt: t1 });
  },
});
registry.attach(store);
// A frame tile placed from a capture at capturedAt:
registry.register(tile, capturedAt);
```

## Tests

- `revisit-correction-registry.test.ts`: the re-placement through the library's functions under a rotated, scaled container and a non-symmetric alignment; no movement after the last node; one-dispatch switch and no accumulation; a JSON-round-tripped (replayed) correction places exactly as live; freeze on a relocalization and on a reference-space reset, a held correction ignored afterwards and the next segment followed; freeze on a newer segment; an object before the first node; `removed`; input validation; store swap and dispose; one tile held by both this registry and the AR-space correction registry through a correction, a relocalization and a new-segment correction keeps the baked pose; `lastApplied` counts the objects re-placed, not the frozen one and not one an older segment's correction leaves as it is; a tile registered after a client reset that moved no frame takes its finished segment's last correction, checked against the library's `getRevisitCorrectionInRawFrameAt`; with the AR-space hook, a correction after a relocalization re-places the tile with the jump still applied (checked against a twin session without the relocalization); the hook and the writes run only when a correction arrives, never on an unrelated dispatch, and once per registration; a new segment is followed from its `segmentStartT`; a finished segment from before a frame move maps nothing; a tile placed once by a finished segment is counted.
- `revisit-correction-registry.no-map.test.ts` (the library mocked to give no map): the object goes back to its raw pose and stays registered.
- `revisit-correction-registry.licence.test.ts`: with the library's licence not activated (no `test-setup` import, in its own file because the activation cannot be undone), a tile stays at its raw pose and nothing throws.
- `revisit-correction-registry.property.test.ts`: any correction (1 to 8 nodes, any spacing, drift and yaw) and any `t1`: the target holds and content at or after the last node never moves; a sequence of corrections ends where the last one alone puts it.
- `../test-utils/revisit-correction-fixtures.ts` ([sidecar](../test-utils/revisit-correction-fixtures.ts.md)): fixtures and the independent check.
