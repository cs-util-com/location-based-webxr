# hold-area.ts

## Purpose

A place on which a thumb rests to end something, so that a take is not ended by a touch in passing.

## Public API

- `onHold(area, down, up)` - `down` when a finger or a key goes down on `area`, `up` when it is lifted, slides away or is taken by the system. Does not throw.

## Invariants & assumptions

- A finger may drift by 40 px. Beyond that it is not resting any more.
- Space and Enter do the same as a finger; a key that repeats is one press.
- One finger holds at a time. Another one that touches and lifts meanwhile changes nothing; one that still rests when the first goes begins a hold of its own.
- A finger whose end is never heard of is forgotten with the next first touch of the screen.
- A finger that slides away gives one `up`, not a second when it is lifted. How long is long enough is the caller's matter.

## Example

```ts
onHold(
  zone,
  () => take.press(),
  () => take.release(),
);
```

## Tests

- `hold-area.test.ts` - rest and lift, a touch the system takes, sliding away, a finger that landed elsewhere, several fingers, one that goes without a word, a key.
