# live-run.ts

## Purpose

One run, from the chosen file to the last round.

## Public API

- `createLiveRun(deps) -> { open(file), continueRun(), pack(), pictureLost(), dispose() }`.
  `pack()` is null without a finished round.

## Invariants & assumptions

- Reads the recording, takes the first piece, shows its first photo before the
  others are read, and hands the job to the worker.
- Holds one splat: the kept round's. After a worse round it is shown again.
- Asked for corrected positions it lines the photos up before the first round;
  where that fails the recorded ones are used, and the log says why.
- A failure, a lost picture among them, ends the worker. The picture
  goes back to the kept round, which is what Save writes.

## Tests

`live-run.test.ts`: a lost picture, before and while there is a recording, and the
course from the file to the worker. The rules it uses are tested in `live-slice`, `live-trainer` and
`live-package`; the whole in the browser run.
