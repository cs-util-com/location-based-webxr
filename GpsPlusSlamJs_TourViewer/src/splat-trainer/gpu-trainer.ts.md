# gpu-trainer.ts

## Purpose

The GPU trainer as the page sees it: a `TrainerAdapter` of kind `gpu`
that plans a stretch's job, takes fewer photos where the graphics card
cannot hold them all, reads its photos from the recording, and
trains it in a worker running Splat.js, so the page stays responsive.

## Public API

- `WorkerLike` - the parts of a `Worker` it uses (`postMessage`,
  `terminate`, `onmessage`, `onerror`).
- `GpuTrainerDeps` - `{ gpu, readPhotos(recording, entries), spawn(),
timer: { now }, settings?, lineUp? }`. `lineUp()` loads what corrects the photos'
  positions (`line-up.ts`); absent, nothing does.
- `createGpuTrainer(deps) -> TrainerAdapter`.
- Internal, not exported: `cardFit(photos, width, height, limits,
settings) -> { budgetBytes, holds } | null` - the card's memory
  budget for the stretch's photos (`memoryBudgetBytes` of
  `training-budget.ts`) and how many of the photos a card with
  `limits` holds at their smallest (`photoScale`), all of them when they fit;
  null when the limits cannot be read; sizes it cannot judge keep the
  budget (still sent to the library) and leave out nothing. The budget and
  the size check are separate steps for that reason. The smallest photo it accepts is
  the larger of the settings' `minShortSidePx` and Splat.js's own floor
  (`SPLAT_JS_MIN_TRAIN_DIM` on the longer side), since the library never
  shrinks a photo below that.
- `jobForCard(inputs, planned, timeScale, settings, limits) -> { kind: "fits",
job, fewer } | { kind: "too-small", detail }` - the stretch's job with fewer
  photos where the card cannot hold them all (`fewer` says how many, else null)
  and the photo memory it allows; the live page plans with it too.
- `trainedOn(window, most) -> PlannedWindow` - the window with at most `most`
  photos to train on, its held-out ones thinned in the same share; the run log
  counts with it too.
- `judgeGpuRun(result, { goodHeldOutDb, weakHeldOutDb }) -> WindowJudgement`.

## Behaviour

- `probe` is `probeWebGpu(gpu)`; the trainer keeps the newest result,
  and `trainWindow` probes itself when the page has not.
- `trainWindow`: says `loading` at once, then `planWindowJob`, then the
  card check: with the adapter's limits known, a stretch with more
  photos than the card holds takes fewer, trained and held out in the share
  they had, each spread evenly (`fewer-photos` in the log); only when fewer
  than `minFrames` are left to train on it ends as `failed` with
  `retryHelps: false`, before any photo is read or worker started. It is sent
  with the budget as the job's `photoBudgetBytes`, which Splat.js shrinks
  its photos to (without limits, none is sent and Splat.js uses its own
  default). Then `readPhotos`
  for the job's entries (a failure ends as `failed`, "The stretch's
  photos could not be read from the recording (...)", `retryHelps:
false`), then one fresh worker per stretch, sent
  `{ type: "train", job, photos }`. Worker progress reaches the page with
  its stage and time to the next look; the worker's looks reach it as
  `onPreview`, and a look that arrives after the abort, or after the
  stretch ended, is closed instead (an `ImageBitmap` holds its pixels
  until closed; through `closePicture` of `kept-look.ts`, so a close that
  throws never escapes the message handler). Its result is passed
  on with its `detail` and `retryHelps`. A worker error ends as
  `failed`, "The trainer stopped unexpectedly (...)", with a retry still
  offered.
- Of a piece with more than `maxFrames` photos to train on, the held-out ones
  are thinned in the same share: they lie in the same memory.
- A second try with `lessMemory` trains on at most 150 photos, and gets half
  of the photo memory the settings and the card allow together, also on a card
  that does not tell its limits.
- **Corrected positions, with `lineUp` and for a sharper version only:** once the
  photos are read, the pose worker lines them up (stage `lining-up`, no time left
  told), ends, and then the training worker starts, with the recorded job and beside it
  the corrected one. Used or not, a `lined-up` note says so. Whatever goes wrong there,
  a `lineUp` that does not load included, trains the recorded job: a stretch never
  fails for it. A second try takes the same way with its fewer photos. The bar gives
  this stage `LINE_UP_SHARE` and the training the rest. A first version, and every
  version without `lineUp`, sends the same message as if this did not exist.
- `onNote` gets the seconds the photos took to read and every note of the
  worker, none after a stop.
- Stop: an abort ends the worker at once and the stretch as `cancelled`
  without a splat; no answer is awaited, so a stretch continued right
  after never runs beside a worker still winding down. An abort always
  reads as `cancelled`, whatever the worker finished before it heard of
  it. The worker is terminated on every path; no worker starts when the
  stop came first.
- The card's limits are the adapter's, and they are the device's too:
  Splat.js (`src/gpu/context.js` at the pinned commit) requests the same
  `high-performance` adapter and its device with `requiredLimits` of the
  adapter's `maxStorageBufferBindingSize` and `maxBufferSize`, each
  capped at 4 GiB. The cap never binds the budget: at the 700e6-byte
  target a binding above about 467 MB is already past the target. A
  Splat.js that stopped requesting the limits (the WebGPU defaults are
  128 MiB per binding) would change this; see `SPLAT_JS_COMMIT`.
- A poor result whose run says `memoryRanOut` is judged `MEMORY_RAN_OUT`,
  whatever else it says: a lost card or a blurred splat follows from it. A
  weak one stays weak and says it next to its own words.
- Memory that ran out is also named, with another try offered, when the
  worker crashes on it or the photos cannot be read for it.
- **What is refused beforehand and what is not:** only the card check refuses, from
  what the card allows in one buffer and one binding. How much graphics memory
  is free no browser tells, so running out of it shows only once it happens,
  and is named only when the card, the library or an error says so. A card
  taken away without a reason reads "The graphics card stopped".
- `judge` (provisional thresholds, `trainer-defaults.ts`): a lost device
  or a failed run is poor; held-out sharpness of at least `goodHeldOutDb`
  is good, of at least `weakHeldOutDb` weak, below that poor; a run that
  ran out of time is at best weak; a stretch without a test set is weak.
  A failed run is judged by `failedJudgement`: "Training stopped: <detail>"
  (or "Training stopped with an error." without one), passing
  `retryHelps: false` on, so it gets no second try by itself.
- The thresholds (20 dB good, 16 dB weak) are provisional and laxer than
  the stricter bars the trainer aims for (good at 21 dB held out and 27 dB at the camera with
  SSIM 0.70; not good under 19 dB held out or 25 dB at the camera): this
  judge reads held-out sharpness only. 16-21 dB for "weak" and 19-22 dB for
  "good" are plausible; a measured judge against people's ratings decides.

- A run trains with `runSettings` of its version (`sharper-settings.ts`). Its
  `timing` splits the wall time into the steps' own, scaled up to all planned
  steps when it was cut off, and the rest.

## Tests

The result's `metrics.positions` says `corrected` only if a correction was
sent and the worker never reported `positions-dropped`. `line-up.test.ts`
checks that case and both ways back to recorded positions. `gpu-trainer.test.ts` with a hand-driven fake worker and timer, on the
synthetic recording: a stretch trained with its photos in job order, a
stop ending the worker at once, a stop before the start, a lost device
and a deadline passed on, a refused library (its detail and
`retryHelps` passed on) and a crashed worker as failed in words,
unreadable photos, a card that holds too few photos refused before any
worker (probed first or not), one that fits only below the trainer's
smallest photo size trained on fewer photos and one that fits above it but under a
320 px shorter side trained (so the floor is on the longer side), one
that fits the default limits trained with the card's budget (192 MiB for
a 128 MiB binding), the budget kept when the photo size cannot be judged,
and one on a card of unknown limits sent none,
`loading` before the photos are read, looks passed on and a late one
closed, after the stop and after the end, a late look whose close throws
passed over; the photos' time and the worker's notes passed on until a stop;
and the judge's thresholds and
failure words, memory that ran out among them (poor and weak results, a
crashed worker, photos that could not be read).
