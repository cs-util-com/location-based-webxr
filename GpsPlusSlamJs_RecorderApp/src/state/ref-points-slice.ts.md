# `ref-points-slice.ts`

## Purpose

Flat Redux slice owning all reference-point entries in the recorder app.
Each `RefPointEntry` is either a live observation (a "Capture" tap) or an
imported known landmark (from the OPFS sidecar fast-path).

The slice is the recorder-side replacement for the library's
`gpsData.referencePoints` field + the legacy recorder `refPoints` slice.
It is registered alongside the legacy slice under a parallel root key
(`refPoints`) and is **pure addition** until sub-step 5.7 of the
slice-collapse plan
collapses the two.

## Public API

| Symbol                                           | Kind     | Description                                                                                                                                                               |
| ------------------------------------------------ | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `RefPointEntry`                                  | type     | One entry: `{ id, timestamp, name?, rawGpsPoint, gpsPoint?, position?, rotation?, capturedAt?, frame? }`.                                                                 |
| `RefPointsState`                                 | type     | `{ entries: RefPointEntry[], frameMoves? }`.                                                                                                                              |
| `refPointsReducer`                               | reducer  | Mounted at `state.refPoints`.                                                                                                                                             |
| `addRefPointEntry(entry)`                        | action   | Appends a single entry.                                                                                                                                                   |
| `setImportedRefPointEntries(entries)`            | action   | Replaces the array wholesale (sidecar startup fast-path).                                                                                                                 |
| `resetRefPoints()`                               | action   | Restores empty initial state.                                                                                                                                             |
| `selectRefPointEntries(state)`                   | selector | Memoised; returns a stable empty sentinel when no entries.                                                                                                                |
| `selectKnownAnchorsByCell(state)`                | selector | Memoised; groups by H3 cell `id`; first-non-null `name` per cell wins.                                                                                                    |
| `selectImportedKnownAnchors(state)`              | selector | Memoised; filters entries by `timestamp === 0` (sidecar imports) and maps to `KnownGeoAnchor[]`. Mirrors the legacy `selectCachedKnownRefPoints` output (Option C, §A.6). |
| `selectImportedRefPointEntries(state)`           | selector | Memoised; the imported entries (`timestamp === 0`) in order, the one home of that marker; a stable empty sentinel when none.                                              |
| `countEntriesByCellInSession(state, start, end)` | helper   | `Map<id, count>` filtered by inclusive timestamp range.                                                                                                                   |

## Invariants

- Multiple entries can share the same `id` (H3 cell). Grouping happens
  only in selectors, never in state.
- `rawGpsPoint` is always present. `gpsPoint` is optional — absent for
  imported entries and for legacy entries replayed from pre-Step-1
  recordings. When present it carries the fused lat/lon (+altitude)
  snapshot in `RawGpsPoint` shape — the visualizer reads only those
  three fields, so storing the slim raw shape avoids re-deriving the
  full state-side `GpsPoint`.
- Reducers never mutate entries in-place; they only push or replace the
  array.
- **Pose time and frame of a live mark.** `capturedAt` is the XR frame
  time of the pose read (`position`, raw WebXR), taken before the picker
  is awaited, so it can be seconds before `timestamp`. `frameMoves` counts
  the odometry frame moves seen so far (the framework's
  `isOdometryFrameMoveType`: a tracking restart, a loop closure, a
  relocalization or an origin reset; a new revisit segment is not one).
  `addRefPointEntry` stamps `frame` as its own count less the action's
  `frameMovesSincePose` (the moves seen between the pose read and the
  dispatch; a live mark reads its pose before the name picker is awaited),
  so a frame move while the picker is open leaves the entry on its pose's
  frame. The action carries that difference, not a count: a replay does
  not see every live frame move (an origin reset is not recorded), so a
  live count would not match the replay's, while the stamp from the
  replay's own count does. `frameMovesSincePose` is never stored; an
  action without it (a recording from before the field) means 0. A
  difference that is not a whole number >= 0 (an edited recording, a store
  reset while the picker is open) stamps `frame: -1`, which never matches. A pose
  whose `frame` differs from `frameMoves` belongs to an odometry frame
  that no longer exists (`ref-point-display.ts`).
- The slice never feeds the alignment: the library's reducers do not
  read it, so reference points stay ground truth to check against.

## Tests

- [ref-points-slice.test.ts](ref-points-slice.test.ts) — reducer
  cases (`addRefPointEntry`, `setImportedRefPointEntries`,
  `resetRefPoints`), the `frame` stamp counting the frame moves seen
  before an entry less the moves since its pose, and a mark after an
  origin reset in the current frame live and in the replay alike, the -1
  stamp for a difference that is not a whole number >= 0, and action-type
  namespace assertions.
- [ref-point-display.test.ts](ref-point-display.test.ts): the `frame`
  stamp seen through the display place (a mark before an origin reset
  shows its snapshot).
- [ref-points-selectors.test.ts](ref-points-selectors.test.ts) —
  `selectRefPointEntries` (incl. stable empty sentinel),
  `selectKnownAnchorsByCell` (grouping, first-non-null name, lat/lon
  surface, memoisation), `selectImportedKnownAnchors` (timestamp-0
  filter, displayName fallback, memoisation, stable empty sentinel),
  `selectImportedRefPointEntries` (timestamp-0 filter keeping whole
  entries in order, memoisation, stable empty sentinel),
  and `countEntriesByCellInSession` (inclusive range filtering).
