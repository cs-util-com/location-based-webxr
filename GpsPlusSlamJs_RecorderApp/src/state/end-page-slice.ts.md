# `state/end-page-slice.ts`

## Purpose

What a tap on the page after a recording has started and is not over yet: the opening of the 3D view. The page draws "Opening..." and a failure from it.

## Public API

- State: `replay` (`idle`, `opening`, `failed`).
- `replayOpening()`, `replayOpened()`, `replayNotOpened()`.
- `selectEndPage(state)`: a store without the slice reads as `idle`.

## Invariants

- `replayOpened` and `replayNotOpened` count only while it is `opening`: an answer that comes after the reset for a new recording changes nothing.
- That the 3D view is open is not here but in the routing slice (`replay`), which the browser's Back follows.
- Not persisted into recordings, and reset with the next recording.

## Example

```ts
store.dispatch(replayOpening());
store.dispatch(started ? replayOpened() : replayNotOpened());
```

## Tests

- `end-page-slice.test.ts`: each transition, late answers, a store without the slice.
