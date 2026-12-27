# viewer-say.ts

## Purpose

The one line of words over the picture: what a person needs to know at this
place and moment.

## Public API

- `sayOf(state, { touch, quiet }) -> string` - "" for nothing. `touch` picks
  the words for a hand or a mouse; `quiet` is true when nothing has moved for a
  moment.
- `noLineWords(state)` - why the file is looked at and not walked; "" when it
  is walked.

## Invariants & assumptions

- `state.atM` is the place that is spoken of. Pass the state with the camera's
  place in it (`viewer-hud.ts` does), not with the one it is on its way to.
- Off the walk it says how the chosen way moves, until that was used.
- One thing at a time, the most urgent first: what the person does now, what
  is at this place, how to move, how to rise. What was done once is not
  explained again (`knows` in the store).
- Metres that are not in the file and metres this device could not open are
  told apart: only the first are a fault of the file.
- A worse stretch is named 6 m before it, and until 4 m behind the seam.
- It names the reasons out of the file, so show it as text.

## Example

```ts
say.textContent = sayOf(store.getState(), { touch, quiet });
```

## Tests

`viewer-say.test.ts`.
