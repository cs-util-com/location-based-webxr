# odometry-frame-slice.ts

## Purpose

The `odometryFrame` slice: one counter of the actions that move the raw odometry frame, so a store subscriber (which sees state, not actions) can tell that the frame moved since it last looked. It is the one decision point for "the raw frame moved" used by the revisit correction registry (live and in a replay) and by the revisit correction feed (live).

## Public API

- `odometryFrameReducer`: a built-in of `createSlamAppStore` under the key `odometryFrame`.
- `OdometryFrameState`: `{ moves }`.
- `isOdometryFrameMoveType(type)`: true for every segmenting action type (`isSegmentingActionType`) and for `tracking/originReset`.
- `RootWithOdometryFrame`: the structural root the selector takes (`odometryFrame` optional).
- `selectOdometryFrameMoves(state)`: the count; `0` for a store without the slice.

## Invariants & assumptions

- **Only a change means anything.** The count has no meaning across stores; a subscriber keeps the value it saw and compares.
- **Other actions keep the state reference**, so a selector over it is stable.
- **Replay counts fewer moves than live:** `tracking/originReset` is not recorded, but the segmenting actions that follow a real frame move are. A consumer that must agree between live and replay keys its decisions on what replays (the registry also freezes on a correction of a newer segment).
- **Not persisted itself:** the slice has no actions of its own; it is derived from actions that are, or are not, recorded by their own slices.

## Examples

```ts
let seen = selectOdometryFrameMoves(store.getState());
store.subscribe(() => {
  const moves = selectOdometryFrameMoves(store.getState());
  if (moves !== seen) {
    seen = moves;
    freezePlacedContent();
  }
});
```

## Tests

- `odometry-frame-slice.test.ts`: counts segmenting actions and `originReset(null)`, ignores other actions with the state reference kept, reads 0 without the slice.
