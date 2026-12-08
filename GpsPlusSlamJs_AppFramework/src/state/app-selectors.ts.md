# app-selectors.ts

## Purpose

App-level selectors over the library slice state. Establishes a consistent `select*` naming convention and provides the foundation for change-gated subscriptions via `subscribeToSelector`. The property-read selectors are plain functions (reference-stable because the state is immutable and the empty fallbacks are module-level constants); only the mapping selector `selectFrameTilesInWebXR` is wrapped in `createSelector`, because it allocates.

## Public API

| Symbol                       | Signature                                             | Returns                                                                            |
| ---------------------------- | ----------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `selectAlignmentMatrix`      | `(state: CombinedRootState) => Matrix4 \| null`       | 4×4 alignment matrix, or null                                                      |
| `selectGpsPositions`         | `(state: CombinedRootState) => readonly GpsPoint[]`   | Recorded GPS positions with metadata                                               |
| `selectOdometryPositions`    | `(state: CombinedRootState) => readonly Vector3[]`    | Odometry positions (AR-local space), revisit-corrected as the alignment reads them |
| `selectOdometryRotations`    | `(state: CombinedRootState) => readonly Quaternion[]` | Odometry rotations (AR-local space)                                                |
| `selectRawOdometryPositions` | `(state: CombinedRootState) => readonly Vector3[]`    | Odometry positions as stored, without the revisit correction                       |
| `selectZeroReference`        | `(state: CombinedRootState) => LatLong \| null`       | GPS origin for coordinate conversion                                               |

`selectFrameTilesInWebXR` uses `state.gpsData` as the input dependency for `createSelector` memoization. If the `gpsData` reference hasn't changed between calls, the cached (mapped) array is returned without re-evaluating. The other selectors read one property and need no memo (removed 2026-09-04, simplify loop: a memo over a property read added a cache and a "memoized" label, not stability).

`selectFrameTilesInWebXR` is the exception: it keys on `state.gpsData?.odometryPath?.points` (not the whole `gpsData`). Because the library reducer uses Immer, unrelated updates (GPS observations, VIO offsets) yield a new `gpsData` reference while `odometryPath.points` keeps its reference via structural sharing. Keying on the points array preserves referential stability of the output across those dispatches, so `wireFrameTileSubscribers` only re-runs when frames actually change.

## Invariants & Assumptions

- Selectors return module-level empty array constants when `gpsData` (or `odometryPath.points`) is null, ensuring stable references for `subscribeToSelector` change detection.
- All selectors replicate the same property access as the library's getter functions (`getAlignmentMatrix`, `getGpsPositions`, etc.) but with `CombinedRootState` typing.
- The `gpsData` property path is part of the library's public `GpsSlamState` interface.

## Examples

```typescript
import { selectAlignmentMatrix, selectGpsPositions } from './app-selectors';

const matrix = selectAlignmentMatrix(store.getState()); // Matrix4 | null
const positions = selectGpsPositions(store.getState()); // readonly GpsPoint[]
```

`selectOdometryPositions` returns the library's `getCorrectedOdometryPositions`: the recorded positions moved by the revisit correction while the library's revisit alignment switch is on, else the stored array itself (memoised by the library, so reference-stable). It falls back to the stored array when the library throws (licence not activated), with one warning in the log per session (tag `AppSelectors`), and to the stable empty array without events.

The corrected positions are in the current raw frame: each moved by `C_now^-1 C(t)` of its segment's correction, anchored at the latest correction's last node, so a pose read at or after that node is unchanged. A pose read before it, the newest included when the last node is later than the newest fix's pose time, is moved by the correction between the two (the test's fifth pose shows it). The rotations stay raw. The map's heading line, which pairs the newest position with the newest rotation, therefore carries a small heading mismatch: the yaw of `C_now^-1 C(t)` at the newest pose time, usually a fraction of a degree; one that pairs older positions with their rotations, or pins a position once where it is added (the fused GPS markers, the replayed pose), reads `selectRawOdometryPositions` instead.

## Tests

`corrected-odometry.test.ts`: with the switch on and a correction, `selectOdometryPositions` is the corrected odometry; with it off, the stored array; with it on and no correction, the stored array itself, one object per state; with no correction the switch changes neither the alignment nor the odometry; a walk over two segments lands where the library's raw-frame map at each pose time puts it; the fused GPS markers and the replayed pose read the raw record. `app-selectors.warn.test.ts`: when the library throws, the raw record and one warning.

Covered by `app-selectors.test.ts` (13 test cases):

- Null state handling: returns null or empty array for each selector
- Populated state: returns correct values by reference
- Reference stability: same reference for same state, stable empty arrays across calls

## Related Files

- [subscribe-to-selector.ts](subscribe-to-selector.ts) — uses these selectors for change detection
- [store-subscribers.ts](../composition/store-subscribers.ts) — primary consumer
- [combined-root-state.ts](combined-root-state.ts) — `CombinedRootState` type definition (it left `store.ts`, which this line still pointed at)
- [the recorder's ref-points-slice.ts](../../../GpsPlusSlamJs_RecorderApp/src/state/ref-points-slice.ts) — `selectImportedKnownAnchors` follows the same pattern; the slice belongs to the recorder, not the framework
