# script-times.ts

## Purpose

When the others speak beside a take that was acted with the script: each when its line came. It gives other times for their takes and touches no recording.

## Public API

- `timesBeside(parts, own, beside)` - `own` is the take with its `lines` and rests, `beside` the takes that play with it. The result has one `Retimed` for each take that changes; it is empty when nothing does. Never throws.

## Invariants & assumptions

- **Worked out from the scene alone.** What a run heard is not stored with a take that waits. The script, the own lines and the rests of the own take say the same to within 0.11 s, so a take that is kept after the page was opened again gives the same play as one that is kept at once.
- Up to the last own line the others come as they did in the run: 0.4 s after an own voice, `BREATH_S` after another line, after a voice that an own line cut into only when that has ended. A line that nobody has recorded takes its estimated time.
- What comes behind the last own line moves in one and keeps the rests it has. So somebody who stops early does not lose what was set by hand further on.
- A line keeps its length: rests inside it stay. Only the rests between lines change, and the quiet before the first one.
- Two lines that follow at once on the recording stay together.
- Takes of one actor never come to lie over each other. A take without lines stays where it is; where the lines beside it do not fit, all takes of that actor stay.
- What the actor of `own` did before `own` stays.
- Nothing changes when a take would end later than a scene may.
- Done twice it changes nothing the second time.

## Example

```ts
const times = timesBeside(scene.parts, draft, others);
// [{ takeId: "t1", from: { startS: 2, lengthS: 9 }, to: { startS: 5.4, lengthS: 9 } }]
```

## Tests

- `script-times.test.ts` - examples for each rule, and random runs: every line that was heard comes when it was heard, no voice becomes longer, shorter or silent, and a second time changes nothing.
- `../theater-document-script.test.ts` - the same as one step of the document.
