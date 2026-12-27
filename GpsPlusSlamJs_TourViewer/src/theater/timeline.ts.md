# timeline.ts

## Purpose

The arithmetic of a scene's time: where takes end, how long the scene is, how it is written and how the strip is scaled.

## Public API

- `endOf(take)`, `sceneLengthS(takes)` - seconds; 0 without takes.
- `clock(s)` - `m:ss`, rounded down.
- `stripLengthS(lastS)` - how much time the strip shows when `lastS` has to be on it.
- `snap(takes, t, reachS, more = [])` - what is nearest to `t` within `reachS`: the start of the scene, an edge of a take or one of `more`. Else `t` itself.
- None throws.

## Invariants & assumptions

- The strip shows at least 20 s, leaves 4 s of room after the last take and grows in steps of 10 s, so it does not creep while a take runs.

## Example

```ts
clock(endOf({ startS: 2, lengthS: 61 })); // "1:03"
```

## Tests

- `timeline.test.ts` - the end of a scene, and what snaps and what does not. `timeline-strip.test.ts` has the length of the strip.
