# script-acting.ts

## Purpose

How the text of a play is acted by one actor: whether they have a line in it, whose recordings are heard meanwhile, who stays silent, and how long it takes.

## Public API

- `isInText(scene, actorId)` - whether that actor is recorded with the text. `false` for a play without one.
- `runFor(scene, actorId)` - the run (`script-turns.ts`) before it starts; `null` for an actor without a line.
- `heardTakes(scene, actorId)` - the takes that are heard and seen in that run.
- `expectedS(run)`, `reachedBy(run, untilS)` - how long the whole text takes, and the last line that is over by a second, -1 for none. Both by estimate where nothing is recorded: nobody knows how fast somebody will speak.
- `improvisedIn(scene, actorId, speeches)` - the others who have lines in the text and only takes without them, each with a `match` or `null`.
- None throws.

## Invariants & assumptions

- Only the text that was taken over counts. What is still written (`scene.typed`) is not acted.
- Heard are kept takes with lines, of actors in the play. Lines of an actor who was taken out, or of nobody, pass by estimate.
- An own older take is not heard: nobody acts beside themselves.
- A take without lines is neither moved nor changed here. With exactly as many speeches that are still heard in it as its actor has lines, and only when it is their only take, the two are put together in order. That is an offer. It counts only after somebody has looked at it (`linesMatched` of the document).

## Example

```ts
const run = runFor(scene, "king");
if (run && expectedS(run) > LONGEST_TAKE_S) {
  const last = run.lines[reachedBy(run, LONGEST_TAKE_S)];
}
```

## Tests

- `script-acting.test.ts` - who has the text, who is heard, the length, and each way an improvised take is matched or not.
