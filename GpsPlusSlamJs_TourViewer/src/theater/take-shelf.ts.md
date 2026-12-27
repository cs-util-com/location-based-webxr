# take-shelf.ts

## Purpose

The takes that can be played now, read from the scene's files and decoded. It holds those that are wanted and lets go of the others, since a decoded minute of a voice takes about 12 MB.

## Public API

- `createTakeShelf({ read, decode, log, onStatus }) -> TakeShelf`
  - `hold(takes)` - holds these and lets go of all others.
  - `get(takeId) -> TakeMedia | null` - `null` while it is read and for one that cannot be played.
  - `statusOf(takeId) -> Promise<TakeStatus | null>` - what came of reading it; `null` when it is not held. Never rejects.

## Invariants & assumptions

- A take is read once as long as it is held, and `onStatus` hears of nothing that nobody wants any more.
- `read()` giving `null`, or failing, makes the take `missing`. It never takes the others with it.
- What is decoded is held outside of the store: it is a resource, not state. The store holds only the status.

## Example

```ts
shelf.hold([{ takeId, libraryId }]);
if ((await shelf.statusOf(takeId)) === "ready") play(shelf.get(takeId));
```

## Tests

- `take-shelf.test.ts` - each status, reading once, letting go, also while it is read, what the log gets.
