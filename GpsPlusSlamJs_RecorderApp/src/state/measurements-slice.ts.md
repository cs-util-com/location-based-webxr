# `state/measurements-slice.ts`

## Purpose

Holds the lengths and areas a person measured with rays while recording, and the rules of a line. Its actions are part of the recording.

## Public API

- `MeasurementsState`: `measurements` (each with points, each with its rays), `activeId` (the line new points go to), `open` (the point being aimed at), `nextId`, `past` (for undo).
- Actions:
  - `rayFired({ ray, completesPoint })`: one ray at the open point; opens the next point, and a new line, when there is none. `completesPoint` is the verdict of `measuring/point-end.ts` at that moment.
  - `lineFinished()`, `areaClosed()`, `lineReopened({ measurementId })`.
  - `retakeStarted({ pointId })`: the old point stays until the new one is done, then the new one takes its id and place.
  - `pointDeleted({ pointId })`: the neighbours join.
  - `stepUndone()`: takes back the last step of any kind.
  - `openRaysDropped()`: the tracking moved its frame. A retake stays open without its rays.
  - `measuringLeft()`: the person left the mode; the open point goes, the line stays. `endSession` of the framework does the same.
- `measurementsReducer`, `selectMeasurements(state)`.

## Invariants and assumptions

- **Persisted.** The prefix is in `persistedExtraPrefixes` of `recorder-store.ts`. Not kept on the reset between two recordings.
- **Only rays are stored.** Everything shown comes from `measurements-view.ts`.
- **A replay needs nothing but these actions.** Which rays form a point is recorded with the ray that ended it, and a reset of the origin, which no recording holds, changes nothing here by itself.
- Rays are raw WebXR. All rays of one point have the same `frame`: a ray from another one drops those before it. `frame` numbers are compared with each other only.
- Dropped rays leave the history too, so undo never brings them back.
- An id is never given out twice, also not after an undo.
- An area with fewer than three points left becomes a line again and is active when no other line is.
- Every payload is checked, because a replay reads it from a file. A bad one, and a step that is not possible, gives the very same state.
- No `createSlice`: the steps compare objects of the state with those of its history, and Immer's drafts have no stable identity.

## Example

```ts
const isEnd = doesPointEnd(measurePoint(rays), rays.length);
store.dispatch(rayFired({ ray, completesPoint: isEnd }));
```

## Tests

- `measurements-slice.test.ts`: every rule above.
- `measurements-slice.property.test.ts`: any order of actions keeps ids, frames and the active line sound; undo takes back exactly one step; junk from a file changes nothing.
- `measurements-replay.test.ts`: a replayed recording gives the same, also after an origin reset it does not hold; a recording without measurements; the next recording.
