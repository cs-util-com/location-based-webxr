# window-run.ts

## Purpose

Trains one stretch with a loaded Splat.js: create the session, load the
photos, set the known cameras and seeds, train to the step budget or the
deadline, score, export and crop (and ends in words when preparing the
graphics card outlasts its cap); it says which stage it is in and, given
a preview, draws looks at the model while it trains. Everything the browser owns (the
library, the clock, the abort signal) comes in, so every ending is
testable with a fake library.

## Public API

- `RunInput` - `{ photos: { name, blob }[], cameras, seeds, evalFrames,
maxIters, deadlineMs, prepareCapMs, keepM, trainPositions,
etaMinIterations, photoBudgetBytes?, maxSplats?, lowMem?, onLoaded? }`; `onLoaded(session)` is
  called once the photos are loaded, before their cameras are set, and ends the
  run as failed when it throws.
- `durationWords(ms)` - a duration in words ("5 min", "40 s"), also
  used by the worker's load cap.
- `RunProgress` - `{ stage, fraction, secondsLeft | null, previewEveryS |
null }` (`stage` a `TrainStage`; the run itself says `preparing`,
  `training` and `checking`, its caller `loading`).
- `RunPreview<P>` - `{ everyMs, take(trainer, ci) -> P | null, post(P) }`.
- `RunResult` - `{ outcome, metrics | null, trainingS, ply | null,
detail?, retryHelps?, memoryRanOut? }`; `detail` says why a `failed` run failed,
  `retryHelps: false` that a second try cannot fix it.
- `RunClock` - `{ now, setTimeout, clearTimeout }`.
- `runWindow(mod, input, onProgress, signal, clock, preview?, note?) ->
Promise<RunResult>`; `note` is told each `RunNote`.

## Behaviour

- Session options: `maxIters`, `holdout: -1` (the named `evalFrames` are
  the test set), `evalHoldEvery` `max(1000, maxIters / 4)`, and
  `trainer: { camOpt: false, expComp: false }`, with `maxSplats` when given
  (else the library's own limit). Splat.js shrinks the
  photos to a memory budget: `photoBudgetBytes` when given (as
  `frames: { targetBudgetBytes }`, the card's own budget), else its
  default.
- `lowMem` is passed on: Splat.js then drops its colour copies of the photos
  once the graphics card has them (`seed()` in `src/session.js`). Its grey
  copies, 4 bytes a pixel, it drops only after a search for unknown cameras,
  which this run never makes, so the run drops them itself once seeded.
  Nothing read afterwards needs either: the scores, the looks and the export
  read the graphics card's buffers and the cameras (read in the pinned
  source).
- The run ends on Splat.js's `train-complete` event (`finished`), on the
  deadline timer (`deadline`), on its `device-lost` event (`gpu-lost`) or
  on the abort (`cancelled`), whichever comes first; a load or a seed
  under way is not waited for once the run must end.
- Preparation cap: from `preparing` until the session is seeded, one
  timer runs, due `prepareCapMs` after `prepareStartedAt` (the caller's
  start of the wait, so the library's download counts too) or after the
  call without it, at once when that moment has passed; when it fires first, the run ends as
  `failed` with "Preparing the graphics card took more than 5 min."
  (whole minutes from a minute on, else seconds), training never starts,
  and the session is disposed. The deadline timer replaces it once seeded.
- A line of Splat.js's `log` event starting "frame loop:" means its training
  loop threw and never runs again; no event says so. While it trains, the
  run then ends as `failed` with that line, after waiting
  `LOST_DEVICE_WAIT_MS` (1000, picked, not measured) for a `device-lost`,
  which names the cause and ends it as `gpu-lost`. Shorter could report a
  lost card as a failure; longer only delays the words. After the training
  the line changes nothing: the model is complete.
- `finished` and `deadline` pause, score and export: `atCameraDb` is the
  mean `evalFramePsnr` over the cameras not in the test set, `heldOutDb`
  is `evalTestPsnr()` (null without a test set). The exported PLY is
  cropped to the splats within `keepM` of a training camera
  (`shellCrop` of `splat-ownership.ts`, then `cropPly` with the same
  reading, so the file is parsed once).
- `cancelled` and `gpu-lost` end without metrics or a splat; any throw
  ends as `failed` with its message in `detail`. Never rejects.
- Progress: `preparing` (fraction 0) before the photos load; `training`
  with `iter / maxIters` and the time left from `liveEta` at each of
  Splat.js's reports, never more than the deadline still allows (the
  smaller of the two); `checking` (the last fraction, no time left) once
  the run is paused, before it is scored and exported.
- Notes for the log: `prepared` once seeded, with the size of the first
  photo in the model and the number of splats; `gpu-error` with the kind and
  the text (at most 300 characters in all) of the first `uncapturederror` of
  the graphics device, which ends nothing by itself; `steps` at each of Splat.js's reports; `trained` once
  when the training ends, whatever ended it; `gpu-lost` with Splat.js's own
  line about it (its `log` event, a line starting "GPU device lost"), which
  comes just before the `device-lost` event that says nothing.
- `memoryRanOut` is set, on any ending, when the graphics device's uncaught
  errors (each is heard, only the first is noted), Splat.js's line about a lost
  device or an ended loop, or a thrown error says so (`saysMemoryRanOut`). An
  error of that kind ends nothing by itself.
- The device is listened to from Splat.js's first log line after it has the
  device, before the photos are uploaded, and at the latest once seeded. An
  error raised before that line, while Splat.js creates its trainer, is not
  heard.
- Looks (with a preview): taken inside Splat.js's `metrics` report, which
  it awaits between training steps, so a look never interleaves with a
  step; the first at the first report, then at the first report at least
  `everyMs` after the previous look, and one more once the run is scored.
  `previewEveryS` is the interval, `everyMs` in seconds (null without a
  preview): a countdown sent only with each report stood still between
  reports.
  The camera is the middle test camera (`session.testCams`), else the
  middle camera not excluded from training. A `take` that returns null
  posts nothing; a throw from `take` or `post` is ignored.
- The view Splat.js offers (`session.view`) is not used: attached, it
  renders on its own about every half second during training, which takes
  time from the optimiser.
- On every path the abort and error listeners are removed, the timers cleared, and the
  session paused and disposed.

## Tests

`window-run.test.ts` with a scripted fake library: a finished stretch
trained, scored, exported and cropped; a cancel during each stage (load,
seed, train, score, export) and before the start; a lost device during
load and training; the deadline; a preparation past its cap during
load and seed; a throwing library; the progress and time left, capped by
the deadline; the stages in order; the looks' timing, camera and final
look; the middle training camera without a test set; a look that throws;
the abort listener removed; the notes of a run, of a lost device, and with
an unknown size or splat count; a training loop that stops, right before a
lost device and after the training; the photo copies let go only when asked;
the device's first error noted once, and none after the run; and memory that
ran out, in each of the ways it is said.
