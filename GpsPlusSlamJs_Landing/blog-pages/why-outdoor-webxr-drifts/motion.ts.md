# `motion.ts`

**Purpose:** numbers that glide to new values, one picture at a time.

## Public API

- `soft`, `out`, `linear`: easings from 0 to 1.
- `createMover(state, { wake, still }): Mover`: changes the numbers of `state`
  in place. It never throws.
  - `move(to, ms = 600, ease = soft): Promise<void>` resolves when its time is
    up, also when a later move has taken over its numbers.
  - `drop(name)` leaves a number where it is.
  - `step(now): boolean` sets the state for this moment; false when nothing is
    left to move.

## Invariants & assumptions

- A finished move is exactly at its target.
- One number has one move at a time, the latest.
- With `still()` a move is at its target at once and its promise is resolved.
- The mover has no clock: a move starts with the first `step` after it, so time
  in a hidden tab is not skipped.

## Example

```ts
const mover = createMover(
  { x: 0 },
  { wake: requestPicture, still: () => false },
);
await mover.move({ x: 1 }, 300, out);
```

## Tests

`motion.test.ts`: the easings, exact ends, taking over, dropping, no motion.
`motion.property.test.ts`: rest at the last targets after any chain of moves.
