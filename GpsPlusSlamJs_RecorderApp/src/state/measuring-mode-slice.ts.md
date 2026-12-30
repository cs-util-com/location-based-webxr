# `state/measuring-mode-slice.ts`

## Purpose

What the measuring mode has open on the screen, and in which tracking frame the phone is.

## Public API

- `MeasuringModeState`: `isOpen`, `card` (a point, a length or a whole shape), `notice` (a short message with its end), `frame`, `isLost`.
- `modeOpened()`, `modeClosed()`, `cardOpened(card)` (takes the place of a message), `cardClosed()`, `noticeShown(notice)`, `noticeCleared()`.
- `measuringModeReducer`, `selectMeasuringMode(state)`.

## Invariants and assumptions

- **Not persisted,** and reset with each new recording.
- **Every way out of a recording closes the mode here,** because its first Stop step (`stopStepReached`) does: the Stop button, Back, the end of the AR session. So the recording controls always come back.
- `frame` grows with every move the recorder knows (`isOdometryFrameMoveType`) and with every tracking loss that recovers. Only a difference means anything; a replay counts fewer.

## Example

```ts
store.dispatch(modeOpened());
const { frame } = selectMeasuringMode(store.getState());
```

## Tests

`measuring-mode-slice.test.ts`: each way out, cards and messages, what counts as a move.
