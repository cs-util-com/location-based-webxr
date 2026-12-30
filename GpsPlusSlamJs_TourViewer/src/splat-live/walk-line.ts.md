# walk-line.ts

## Purpose

The line of the walk at the bottom of the live page's picture: a round button that plays and
stops, a slider, and the metres walked.

## Public API

- `lineOf(viewerState) -> WalkLine | null` - `{ atM, lengthM, playing }` in metres from the
  walk's start; null while nothing is in view or the file has no line to walk on.
- `lineOfRun(liveState, viewerState)` - the line of a run that is held or over: where it was left
  last, and once its pieces are walked where the person is. Null while it calculates.
- `WALK_LINE_HTML`, and `attachWalkLine(root, { onPlay, onSlide }) -> { render(line) }`. Throws
  where the markup is missing. `render(null)` takes the line away.

## Invariants & assumptions

- The place and whether it plays are in the store; here is only whether a finger is on the
  slider. While it is, the knob stays under it; let go, it goes to where the person stands,
  since nobody stands in a gap.
- The slider is the browser's own, so the arrows, Page up, Home and End work. The metres are
  read to a screen reader as the slider's value only.
- Metres count from where the walk begins, not from the recording's zero.

## Example

`attachWalkLine(root, { onPlay, onSlide }).render(lineOf(state));`

## Tests

`walk-line.test.ts`, the whole page in `live-opening.test.ts` and
`playwright-tests/splat-open-saved.spec.js`.
