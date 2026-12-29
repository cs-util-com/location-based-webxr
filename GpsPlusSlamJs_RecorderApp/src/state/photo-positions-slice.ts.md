# `state/photo-positions-slice.ts`

## Purpose

How far the calculation of the exact photo positions of the finished recording is (`recording/photo-positions-job.ts`). The line on the summary, the buttons that wait during the write and the question before leaving read it.

## Public API

- `PhotoPositionsState`: `phase`, `sessionName`, `piece` and `pieces` (0 until known), `fraction` (of all pieces, 0 to 1).
  - `off`: no calculation belongs to this summary. Always so without `?positions=exact`.
  - `running`, then `saving` while the zip is written.
  - `done`: the positions are in the zip, which was read back.
  - `kept`: the recorded positions stay; the zip is as it was.
  - `failed`: the zip is not known to be whole, after the write or before it. The browser copy stays.
- `leaving`: New Recording or Back was tapped, and the page waits for the end of the calculation, a few seconds at most.
- Actions: `photoPositionsStarted(sessionName)`, `photoPositionsProgressed({ sessionName, piece, pieces, fraction })` (`fraction` of this piece), `photoPositionsSaving(sessionName)`, `photoPositionsAwaited(waits)` (sets `leaving`; ignored while `off`), `photoPositionsEnded({ sessionName, phase })`.
- `selectPhotoPositions(state)`: a store without the slice reads as `off`.
- `selectSavingPositions(state)`: true while the zip is written: nobody may leave, share or start a recording.

## Invariants & assumptions

- Each action names its recording; one that names another is ignored, so a late answer never moves the next recording's line.
- `done` is reached from `saving` only. The progress never goes back, and a number that is none is ignored.
- The reset for a new recording clears it (it is not in the store's keep-list), and it is not persisted into recordings.

## Example

```ts
store.dispatch(photoPositionsStarted(sessionName));
store.dispatch(
  photoPositionsProgressed({ sessionName, piece: 2, pieces: 5, fraction: 0.4 })
);
```

## Tests

`photo-positions-slice.test.ts`: the way through the phases, never `done` without a write, waiting only for a calculation there is, no counting down, other recordings ignored. `recorder-store.test.ts` holds that it is not persisted.
