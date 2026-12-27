# `state/survey-points-slice.ts`

## Purpose

Holds the official boundary points around the user and how their loading stands, for the AR view and the note. The loader (`survey-points/wire-survey-point-loading.ts`) is the only one that dispatches into it.

## Public API

- `SurveyPointsState`:
  - `phase`: `idle`, `loading`, `ready`, `failed` or `uncovered` (no source for this area).
  - `sourceId`, `cell`: whom and what the last attempt asked for. `cell` is null after an abort.
  - `attempts`, `lastAttemptAt`: for the retry rule of the loader.
  - `points`: every marked point of the last answer. `incomplete`: the service had more.
- `loadStarted({ sourceId, cell, at })`: counts the attempt up for the same cell, else starts at 1. The old points stay.
- `loadSucceeded({ cell, points, incomplete })`, `loadFailed({ cell })`: ignored unless this cell is being loaded. A failure keeps the points.
- `loadAborted()`: only while loading. Clears `cell` and `attempts`; the phase falls back to `ready` with points, else `idle`.
- `areaUncovered()`: clears everything.
- `selectSurveyPoints(state)`, `surveyPointsReducer`.

## Invariants and assumptions

- **Not persisted into the recording,** and not kept on the reset between two recordings: each recording starts empty and cannot inherit used-up attempts.
- **No reference points and no part of the alignment:** nothing here touches `refPoints` or `gpsData`.
- `cell` says where the user is to about 300 m, so it is not logged.

## Example

```ts
store.dispatch(loadStarted({ sourceId: 'nw', cell, at: Date.now() }));
store.dispatch(loadSucceeded({ cell, points, incomplete: false }));
```

## Tests

- `survey-points-slice.test.ts`: each rule above.
- `recorder-store.test.ts`: the actions are never persisted, and the reset empties the slice.
