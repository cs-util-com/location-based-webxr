# trainer-adapter.ts

## Purpose

The interface between the splat trainer page and whatever trains a
stretch: the GPU trainer (`gpu-trainer.ts`), the page's default, and the
scripted practice trainer (`fake-trainer.ts`), behind the same interface.

## Public API

- `GpuProbe` - `{ kind: "ready" } | { kind: "integrated" } | { kind:
"no-webgpu" } | { kind: "no-adapter", detail }`: a browser without WebGPU,
  and one that has it but gives the page no graphics card, with the reason in
  a sentence.
- `TrainRequest` - `{ window: PlannedWindow, attempt, timeScale, lessMemory?,
inputs, recording: Blob }` (the recording file, for its photos); `attempt`
  counts every try, `timeScale` doubles when the person asks for one, and
  `lessMemory` marks the second try after a failure.
- `LINE_UP_SHARE` - the part of a run's bar the stage `lining-up` takes, where a run
  has it: 0.2, a guess. `LinedUpNote` and `notLinedUp(photos, why, report?)`: what is
  told of it.
- `TrainStage` - `loading | lining-up | preparing | training | checking`: loading the
  trainer, preparing the graphics card (photos and seeds uploaded, before
  the first step), training, and checking the result (scoring, export).
- `TrainProgress` - `{ stage, fraction, secondsLeft | null, previewEveryS
| null }`; the practice trainer only ever says `training`.
- `TrainEvents` (internal, the type of `trainWindow`'s second argument) -
  `onProgress(progress)`, `onPreview(picture)`, and optionally
  `onNote(note)`.
- `RunNote` - something the run did, for its log, sent as it happens:
  `photos-read`, `fewer-photos` (the card cannot hold all of them), `lined-up` (whether a sharper version trains on corrected
  positions, why not, and the numbers behind it), `positions-dropped`
  (the photos could not be freed from the lens, so the recorded positions are used), `library`, `seeds` (with their count), `prepared` (with the
  size the photos train at and the number of splats, each null when
  unknown), `steps` at each report, `trained` when the training ended for any
  reason, `gpu-error` with the first error the graphics card reported on its
  own, and `gpu-lost` with the library's words. The practice trainer sends none.
- `TrainOutcome` - `finished | deadline | gpu-lost | failed | cancelled`.
- `WindowMetrics` includes `atCameraDb`, nullable `heldOutDb`, `photosUsed`
  and optional `positions` (`recorded` or `corrected`) for this result.
  `line-up.test.ts` covers correction and fallback.
- `WindowTrainResult` - `{ outcome, metrics | null, trainingS, ply: Blob
| null, detail?, retryHelps?, memoryRanOut? }`: `detail` says why a `failed` run
  failed; `retryHelps: false` that a second try cannot fix it (a library
  of the wrong version, a photo that will not read, a card too
  small for even a few photos).
- `WindowJudgement` - `{ verdict: good | weak | poor, reasons, say,
retryHelps? }`; `retryHelps: false` keeps a second try from starting.
- `failedJudgement(result)` - poor, "the trainer stopped", saying
  "Training stopped: <detail>" (or "Training stopped with an error."
  without one) and passing `retryHelps: false` on.
- `memoryRanOut` - the card, the library or an error said that memory ran
  out, the card's or the page's (`saysMemoryRanOut(text)`). `MEMORY_RAN_OUT` is the judgement of a run that came to
  nothing for it; `failedJudgement` gives it for such a run.
- `GpuProbe` - `ready` and `integrated` carry the adapter's `limits`
  (`maxStorageBufferBindingSize`, `maxBufferSize`) when it reports both as
  positive numbers; the GPU trainer's window check reads them.
- `TrainerAdapter` - `{ kind: "practice" | "gpu", probe(),
trainWindow(request, events, signal), judge(request, result) }`.
  `trainWindow` resolves `cancelled` once `signal` aborts.
- `probeWebGpu(gpu) -> Promise<GpuProbe>` - asks for a high-performance
  adapter. No `gpu` is `no-webgpu`; no adapter, a fallback adapter or any
  throw is `no-adapter`; vendor `intel` with an architecture that is not one of
  Intel's graphics-card families (Arc: `xe-hpg`, `xe2-hpg`), or an
  architecture or description naming integrated, UHD or Iris graphics, is
  `integrated`. `adapter.info` may say too little to be sure, so the page
  words this as likely ("seems to use"). Passes the adapter's memory
  limits on when both are positive. Never throws.

## Invariants and decisions

- `judge` lives on the adapter, so the page carries no verdict thresholds
  of its own; the GPU trainer's provisional rules are in `gpu-trainer.ts`.

`TrainRequest.version` and `stepGain` say which version of the stretch a run
makes and how many times the first one's steps it trains. A result's optional
`timing` (`TrainTiming`) says how long the steps took and how long the rest.

## Tests

`trainer-adapter.test.ts`: every probe branch (missing, null adapter,
fallback, throwing, rejecting, built-in graphics, an Intel Arc card,
graphics card), and the memory limits passed on or left out.
