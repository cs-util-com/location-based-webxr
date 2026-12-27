# script-turns.ts

## Purpose

Whose turn it is while somebody acts one figure of a play with its text, and what ends it. An own line ends by a tap and by nothing else. A recorded voice ends with its sound. A line that nobody has recorded passes at an estimated pace.

## Public API

- `createRun({ parts, actorId, voiceS }) -> ScriptRun` - `voiceS`: by line id, how many seconds its recorded voice lasts. The parts follow each other.
- `reduce(run, action) -> ScriptRun` - the same object when nothing changes. Actions carry `now`, seconds:
  - `start`; `tick`, with every picture; `resume`.
  - `said` - the tap; `voice` is where `voice-span.ts` found the voice, `null` keeps the whole turn.
  - `cut` - an own line begins while the recorded voice before it sounds.
  - `again` - the line at hand anew when `hasSpoken`, else the last own one.
  - `back` - to the said own line `index`; from there everything is said again.
  - `pause` - `voice` is what was half said. `end` - keeps everything, also old tries; with `now` and `voice` also what was said so far of an own line.
- `canCut`, `soundingAt`, `ownKept`, `untilOwn`, `roleOf`, `lengthOf`, `breathBefore` - what a page asks. An `index` counts the lines of all parts.
- `BREATH_S` 0.35 - between a tap and the next voice, and between two lines of others.
- None throws.

## Invariants & assumptions

- `now` never goes back. For `script-take.ts` it has to be the second of the tape, which runs on while the play is paused.
- Taps within 0.3 s after an own line or a voice began do nothing.
- A try that nobody ended by a tap has `isHalf: true`. A page that stops in the middle of an own line asks `voice-span.ts` for the turn so far and passes it on; otherwise that line is lost.
- An own line that was said once stays in `said` or `spare` until a new try replaces it. A half one replaces only an older half one.
- A line that cut in is begun again together with the voice it cut into. Whoever comes next waits until both are over.
- `soundingAt` tells who is heard, not whose turn it is: the voice below stays while the next line waits for it, and nobody sounds in the breath before a line.
- A voice that an own line cut into is in `said` at once, with the end it will have. Where a pause, a way back, a new try, the end of the play or an `end` with `now` stops it before that, it gets `isHalf: true`.
- `tries` holds every try that was ever kept, also replaced ones, in the order of the clock. `script-take.ts` picks from it. Nothing else of the run differs from the prototype, but that a newer half try takes the place of an older one and that `isHalf` is told.
- `pauseS` and `to` of a line are not looked at.
- The length of a voice is above 0 and finite; the caller has checked it.

## Example

```ts
let run = createRun({ parts, actorId: "ada", voiceS: { "a/2": 3.1 } });
run = reduce(run, { type: "start", now: 0 });
run = reduce(run, { type: "said", now: 4, voice: { fromS: 0.6, toS: 3.2 } });
```

## Tests

- `script-turns.test.ts` - random runs beside the prototype, with cuts, ways back and stops: the same state and the same answers after each step; what `tries` holds; which voice sounds; examples for each rule.
- `script-take.test.ts` - whole runs to what is stored.
