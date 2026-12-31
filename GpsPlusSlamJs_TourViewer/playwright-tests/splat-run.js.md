# splat-run.js

## Purpose

A run of the splat page in a browser without a trainer, for the specs that need one: a worker that
only speaks as the trainer does, a rendered walk to train on, and taps that wait.

## Public API

- `fakeWorker(ply) -> string` - the worker's script. A new piece gets to step 3,000 and stays there
  until "Good enough"; one that came back is trained to its end. A finished splat that is made
  sharper gets 500 steps further and stays there. It notes in the log what it was given. `ply` is the splat it shows, in base64.
- `makeSplat(page) -> Promise<string>` - such a splat. The page must be open.
- `chooseWalk(page, laps?)` - hands the page a rendered recording: 8 photos in a straight line, or
  100 photos for each lap round the room, which `metres=10` cuts into several pieces.
- `tap(page, name)` - `name` whole, or a pattern: taps a button until it is gone: the page takes no tap in the first moment
  after a button came.

## Invariants & assumptions

- The photos, the reader, the storage and the picture are real; only the training is not.

## Tests

`splat-live-return.spec.js`, `splat-open-saved.spec.js`.
