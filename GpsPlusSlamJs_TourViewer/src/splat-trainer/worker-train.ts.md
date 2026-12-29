# worker-train.ts

## Purpose

The trainer worker's work for one stretch, apart from its message
plumbing: say it is loading, load Splat.js, decode the photos that seed, build and thin the
seeds, and run the stretch (`window-run.ts`). The import, the decoder and
the clock come in, so the whole path runs in a unit test.

## Public API

- `DecodedPhoto` - `{ width, height, data }`, RGBA bytes row by row
  (`ImageData` has this shape).
- `TrainMessage` - `{ type: "train", job: WindowJob, photos: Blob[],
corrected? }`, one photo per job photo, same order. `corrected`, `{ job,
bend }`, is the same stretch on corrected camera positions; its photos are some
  of `job`'s, found by name.
- `ToWorker` - a `TrainMessage` (the page stops a stretch by ending the
  worker, so nothing else is sent).
- `FromWorker` - `{ type: "progress", progress }`, `{ type: "preview",
picture: ImageBitmap }`, `{ type: "note", note }` or `{ type: "result",
result }`.
- `WorkerTrainDeps<P>` - `{ load, decode, clock, preview?, note? }`; `note`
  is told what the run did (`RunNote`; `serveTrainer` posts each), `preview` is
  the run's `RunPreview<P>`, passed to `runWindow` as it is.
- `colourSampler(photo, width, height) -> ColourAt` - a camera pixel
  scaled to the decoded photo's size; null off the photo.
- `photoSeeds(photo, job, colour, bend?) -> { depth, shell }` - the start points
  one photo gives, for this worker and the live page's.
- `bentColour(colour, K, bend) -> ColourAt` - a photo's colour at a place of the
  straight view its lens would have shown without the bend.
- `trainInWorker(msg, onProgress, signal, deps) -> Promise<RunResult>`.
- `serveTrainer(post, deps, train = trainInWorker) -> (msg) => void` -
  the worker's message handler: trains the first message's stretch only,
  posts its progress and result, and turns a rejected training into a
  `failed` result, "The trainer stopped unexpectedly (...)", so the page
  never waits on a worker that will not answer; it carries `memoryRanOut`
  when the error says that memory ran out.

## Behaviour

- Never rejects. A photo list that does not match the job, a library that
  will not load, or a photo that will not decode ("A photo could not be
  read (...)") ends as `failed` with the sentence in `detail`. A library
  of the wrong version (`SplatJsMismatchError`) and a photo that will not
  decode carry `retryHelps: false` (a second try meets the same library
  and the same photo), unless memory ran out while decoding: then
  `memoryRanOut` is set and the retry stays. A library that could not be downloaded leaves a
  retry on offer, since the network may be back.
- Known and accepted: some load failures that are just as permanent still
  offer a retry, because they arrive as the same plain error as a failed
  download: an import the page's content security policy refuses, and a
  module that throws while it is evaluated. "Train again" then fails the
  same way each time; harmless, and telling them apart from a network
  error would need the browser's own error text, which is not a contract.
- The load is capped by the job's `prepareCapMs`: a library that has not
  arrived by then ends as `failed`, "The splat trainer library did not
  arrive within <duration>.", with a retry on offer; the cap's timer is
  cleared on every path. An abort before training ends as `cancelled`.
  The job's `prepareCapMs` and `photoBudgetBytes` reach the run, with
  the call's start as `prepareStartedAt`: download, seed decoding and
  preparation share one cap, so a stuck stretch fails at most
  `prepareCapMs` after it began, not twice that.
- **Corrected positions and freed photos go together or not at all.** With
  `corrected`, the seeds come from its job (the shell's colours read through the
  bend), and once the library has loaded the photos they are freed from the bend
  (`freeFrames`), before the cameras are set. Where that cannot be done, the session
  is let go, `positions-dropped` is noted with the reason, and `job` is trained from
  the start, with a preparation cap of its own.
- It notes the seconds the library took and, apart from them, the seconds
  and the number of the seeds; the run's own notes take the same way.
- The first progress, before the library is asked for, is `loading`.
- Only photos with depth samples or a shell flag are decoded; depth seeds
  are thinned by `seedVoxelM`, shell seeds by `shellVoxelM`; under a job's
  `maxSplats` both are then thinned evenly (`seedsWithin`). A job's `lowMem`
  reaches the run.

## Tests

`worker-train.test.ts`: the sampler's scaling and edges, a refused
library before any decode (no retry), a library that could not be
downloaded (retry offered), a library that does not arrive within the
cap, only seeding photos decoded and their seeds
thinned, the run handed the call's start so both caps fall due at one moment,
corrected positions with the photos freed before their cameras are set, and the
recorded job trained from the start when they cannot be; a decode failure in words, a mismatched photo list, a cancel
while seeding, the splat limit reaching the library with the seeds thinned
under it, `lowMem` reaching it, `loading` said before the library arrives, and the
preview passed on to the run; `serveTrainer` posting a failed result for
a rejected training, saying whether memory ran out, and training only the
first message; the notes in order,
and posted as messages.
