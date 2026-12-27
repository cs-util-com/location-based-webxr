# script-follow.ts

## Purpose

Where the page of a script stands: at the line at hand, except while a finger reads ahead.

## Public API

- `lineAt(run, now)` - the index of the line that belongs at the reading height.
- `FOLLOWING`, `follow(state, type, now)`, `isFree(state, now)` - whether the page belongs to a finger. `type`: `touch`, `lift`, `drift` (the page moved, and not by itself), `turn` (the own turn has come).
- `REST_S` 2, `GLIDE_S` 0.5, `LEAD_S` 0.6 - seconds.
- None throws.

## Invariants & assumptions

- The page sets off `LEAD_S` before the own turn and glides for `GLIDE_S`, so that it stands still when the turn is there. Only cutting in and going back make it glide within an own line.
- The own turn takes the page back at once, also from a finger that still holds it. Else it goes back `REST_S` after the last movement. A tap that moved nothing keeps nothing waiting.
- `now` is 0 or more.

## Example

```ts
if (!isFree(state, now)) glideTo(lineAt(run, now));
```

## Tests

- `script-turns.test.ts` - `lineAt` beside the prototype in random runs, and just before a turn; the ways of a finger.
