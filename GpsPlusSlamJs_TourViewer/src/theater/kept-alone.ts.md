# kept-alone.ts

## Purpose

A scene without its bin, for whoever must not find one there. A take that went on from a take of the bin has its place from that one, so it is told itself where it stands before that one goes.

## Public API

- `keptAlone(scene, movementIn) -> Promise<TheaterScene>` - `scene` with only its kept takes. `scene` itself when it has no bin. Rejects when `movementIn` does.
  - `movementIn(takeId) -> Promise<StoredMovement | null>` - how a take moved (`movementsIn` in `scene-folder.ts`); `null` for one that cannot be seen. Asked only for takes that go on from one of the bin, and for the ones before them.
- `withoutBin(scene) -> TheaterScene` - the same without a look at any recording: as the scene is once its bin was emptied.

## Invariants & assumptions

- A take that goes on from another has two things from it: where it is joined to it (`jointOf`), and what the pins of that one, or the base of its actor, had come to at that second. The first is written as its `joint`, the second as a pin at its beginning.
  - One that has a pin of its own at its beginning needs no second one: that took it off the other take already.
  - One that nothing had moved is marked `asActed`, or the base of its actor would move it from then on.
- A take whose recording, or that of the one before it, cannot be seen is left as it is: the player shows it without the other one, too.
- Two things are different afterwards, both at the very beginning of such a take: for 0.3 s it no longer moves over from the other one, and somebody it looked at already is looked at anew, within 0.5 s.

## Example

```ts
const left = await keptAlone(scene, movementsIn(files, sceneId));
```

## Tests

- `scene-takeover.test.ts` - "stands where it stood": with and without a joint, with pins and bases in either take, through a chain, and with another way to move.
- `scene-import.test.ts` - `withoutBin`.
