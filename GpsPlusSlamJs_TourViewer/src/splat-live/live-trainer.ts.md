# live-trainer.ts

## Purpose

The live page's trainer as its worker runs it.

## Public API

- `createLiveTrainer(post, deps) -> (message: ToLive) => void`.
- `ToLive`: `warm`, `open`, `moving`, `pace`, `pause`, `shown`, `finish`. `FromLive`:
  `stage`, `step`, `splat`, `ended`, `failed`, `note`.

## Invariants & assumptions

- **Order:** graphics programs (at `warm`, with one step on one splat, because a
  program may be built only at its first use), photos, start splats shown, card
  filled, first step.
- **One plan** (`run-plan.ts`) from the first step: small photos for 60 % of it, step
  sizes falling from 4 times (scale, turn) and 2 times (opacity) to 1 at its end, colour
  degree 3, one degree in 1,000 steps. The position step size falls to a hundredth at
  three quarters of it.
- **No thin discs** (`round`): Splat.js's own `blobRatio`, here 5, holds a splat's
  longest axis at 5 times its shortest after every step. A flat disc
  seen from its edge draws a line, and those lines were needles in the picture; with
  8 they came back.
- **The far background stays** (`far`): splats farther than `keepM` from every camera
  are only cut from the file with `far=0`. Cutting them left holes in windows and sky.
- **Splats are added** by the library's own rule every 2,500 steps in the first three
  quarters of the plan. Never in its last 300 steps nor in the finish, and no renewal is
  shown within 300 steps after: the picture is worse for so long.
- **`pause`** holds the training and the scoring, beside the finger and the pace; each
  holds alone.
- **`finish`** ("Good enough") ends the pause and the run 300 steps later, or at the end of
  the plan when that is nearer. Nothing else changes in it.
- With `besideAr` the run has no end of its own: past the plan it goes on with the plan's
  last step sizes until `finish`, so that a fast card cannot end within the measurement.
- **A run that came back** (`open` with `resume`: a splat, its step, the scene's size and
  the step at which splats were added last) goes on in the same plan: step sizes, colour
  degree, small photos and the next adding are those of a run in one go at that step. It
  makes and shows no start splats. The running averages begin at zero and count from
  there (`adamT0`). A file with another number of colour terms is refused.
- **A run that is made sharper** (`open` with `reuse`, beside `resume` and the longer plan
  in `job.maxIters`) is the same but for the splats that show nothing: they are moved every
  1,000 steps instead of 2,500, at most 20 % of all splats at a time instead of 5 %, and not
  after three quarters of the plan (`REUSE` in `run-plan.ts`). Its step sizes go back up to
  those the longer plan has at that step.
- Every `splat` and `ended` carries that size and that step (`carry`), so that the page
  can store them. The size is never guessed again: every step size of a place hangs on it.
- The page answers each `splat` with `shown`; training waits for it.
- When the card says that memory ran out, the run ends: its steps would train nothing.
- `failed` has `card` where the graphics card is gone or was never there: that is no fault of
  the piece it trained.
- **A run without a real score is `failed`, never `ended`:** no
  finite score at the photos trained on, or none at the held-out photos where there
  are some. That is what a card that dropped the work gives.
- A card that is already lost when it is handed over ends the run as well.
- There is no time limit: the person sees how far it is. After `failed` the page
  ends the worker.

`{ type: "pace", share: 0.25 }` requests quarter speed. Zero also holds the scoring. During AR, `shown` means the page accepted the splat for later display.

## Tests

`live-trainer.test.ts` with a trainer that only counts; `going-on.test.ts` with the real
one on a card that does nothing: every later step's values are those of the run in one go,
and of one that is made sharper those of the longer plan, with its own moving of splats.
