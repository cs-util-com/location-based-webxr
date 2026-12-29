# live-trainer.ts

## Purpose

The live page's trainer as its worker runs it.

## Public API

- `createLiveTrainer(post, deps) -> (message: ToLive) => void`.
- `ToLive`: `warm`, `open`, `moving`, `pace`, `shown`, `continue`. `FromLive`: `stage`,
  `step`, `splat`, `round`, `failed`, `note`.
- `LATER_STEPS`.

## Invariants & assumptions

- **Order:** graphics programs (at `warm`, with one step on one splat, because a
  program may be built only at its first use), photos, start splats shown, card
  filled, first step.
- **First round:** small photos for 60 % of it, step sizes falling from 4 times
  (scale, turn) and 2 times (opacity) to 1, colour degree 2. Each has its switch.
- **No thin discs** (`round`): Splat.js's own `blobRatio`, here 5, holds a splat's
  longest axis at 5 times its shortest after every step, in all rounds. A flat disc
  seen from its edge draws a line, and those lines were needles in the picture; with
  8 they came back.
- **The far background stays** (`far`): splats farther than `keepM` from every camera
  are only cut from the file with `far=0`. Cutting them left holes in windows and sky.
- **Continue:** the same trainer with all its running averages; colour degree 3
  before the next step; 5,000 more steps.
- **The position step size** is laid out for the whole length known so far, as the
  library's `continueFor` does it: it falls to a hundredth at three quarters of
  it. After 3,000 steps it is at a hundredth; Continue lays it out for 8,000, so
  it starts again at a tenth and falls to a hundredth at step 6,000; a third round
  (13,000) starts at about a fortieth. So a splat may get slightly worse at first.
  Not measured; the page keeps the better round.
- `tend` is the place for a rule that adds splats. Today it is the library's own,
  which adds none in a first round of 3,000 steps.
- The page answers each `splat` with `shown`; training waits for it.
- When the card says that memory ran out, the run ends: its steps would train nothing.
- **A round without a real score is `failed`, never `round`,** the first one too: no
  finite score at the photos trained on, or none at the held-out photos where there
  are some. That is what a card that dropped the work gives.
- A card that is already lost when it is handed over ends the run as well.
- There is no time limit: the person sees how far it is. After `failed` the page
  ends the worker.

`{ type: "pace", share: 0.25 }` requests quarter speed across rounds. Zero also holds the scoring after a round and the colour expansion on Continue. At a fraction the scoring runs unpaced; the log says when a round ended. During AR, `shown` means the page accepted the splat for later display.

## Tests

`live-trainer.test.ts` with a trainer that only counts.
