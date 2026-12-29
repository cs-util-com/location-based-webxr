# live-run.ts

## Purpose

One run, from the chosen file to the last round.

## Public API

- `createLiveRun(deps) -> { open(file), continueRun(), pack(), pictureLost(), dispose() }`.
  `pack()` is null without a finished round.

## Invariants & assumptions

- Reads the recording, takes the first piece, shows its first photo before the
  others are read, and hands the job to the worker.
- Outside AR it holds the kept round's splat. After a worse round it is shown again.
- With `place` (`piece-positions.ts`) it trains on corrected positions: those of the
  recording, those kept in the browser, or calculated before the first round. Only
  the calculation shows its stage. Where all fail the recorded ones are used, and the
  log says why. Without `place` nothing stored is looked at.
- `pack()` adds the positions as `photo-positions/1.json` when the splat was trained
  on corrected ones.
- A failure, a lost picture among them, ends the worker. The picture
  goes back to the kept round, which is what Save writes.

`startAr(request)` needs the switch, support and a first step. It releases a pending draw once and acknowledges new splats immediately, retaining only the newest for display on exit alongside the best for saving. Rounds continue automatically during AR. A failure ends the session, and the kept round is shown once the camera is gone. `live-run.test.ts` covers these transitions.

## Tests

`live-run.test.ts`: a lost picture, before and while there is a recording, and the
course from the file to the worker, stored positions giving the same job without
the stage, and what goes into the package. The rules it uses are tested in `live-slice`, `live-trainer` and
`live-package`; the whole in the browser run.
