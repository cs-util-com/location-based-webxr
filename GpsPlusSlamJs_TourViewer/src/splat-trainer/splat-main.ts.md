# splat-main.ts

## Purpose

Entry of the splat trainer page (`splat/old/index.html`): chooses the trainer
from the address (`trainer-choice.ts`), creates the page store with the
real recording reader and window planner, mounts the page, and probes the
graphics card.

## Behaviour

- The settings, for the trainer, the window plan and the log, are
  `runProfile` of the address and the device (`isHandheld`).
- By default - the GPU trainer (`gpu-trainer.ts`): the real probe,
  photos read with `readRecordingPhotos`, one worker per stretch started
  by `trainerWorkerSpawner` (no Referer reaches the CDN).
- `?trainer=practice` - the practice trainer on the window's timers, with
  `pace`, `gpu`, `lost`, `memory`, `sharpermemory` and `poor` from the address and painted practice pictures.
- `positions=exact` with any trainer - a sharper version first corrects the photos'
  positions: the GPU trainer gets a `lineUp` that imports `photo-poses-spawn.ts` when
  first needed, the practice trainer shows the stage, the store tells no time that
  leaves it out, and the log names it among its facts.
- The reader's progress (`readSplatInputs`'s `onProgress`) reaches the
  store, which shows it as the read bar.
- No device is refused for what it is: the probe alone decides.
- The walked line breaks at the planner's own jump speed, so it breaks
  where the stretches do.
- Saving writes through the framework's `writeFileOrAbort`, or downloads
  with `downloadBlob` where there is no save dialog.
- The real trainer's runs are logged on every device: `createRunRecorder`
  stands around the reader, the plan and the trainer and hears each save
  (`onSave`). It receives the local clock and only `location.search`.
  The store reads the log through `logText` for packing. The page also offers stored logs. Its facts (settings, browser, window, graphics card) are read
  once when the page opens; the WebGL context
  the card's name comes from is given back at once.
- The walk is handed to the viewer page when it asks
  (`offerWalk`, `partsToLookAt`), for as long as this page is open. In a
  browser that cannot hand them over (`canHandOver`) "Look at it" opens the closer look.
  A tab
  opened there hides this one, which the wake lock and some browsers take
  badly while it trains; whether it slows the training was not measured.
- While the real trainer trains, on every device, the screen wake lock is
  held (`duringTraining` with the recorder's `training`, which uses
  `guardRun`). The practice trainer takes no lock and keeps no log.
- On `pagehide` the lock is let go and the page and the store are disposed (the job is aborted),
  unless the page goes into the back/forward cache (`event.persisted`): it
  comes back alive from there and must keep running.
- The paper colour for practice pictures is read from the page root, where
  the page's tokens live (`.splat-page`).
- A finished stretch's look is kept by `lookKeeper(browserLookTools)`
  (`kept-look.ts`: a 480 px picture for the page, a 1200 px JPEG for the closer look), and the page decodes that JPEG with `createImageBitmap` when that opens.

## Tests

No unit test of its own: it only wires tested modules (the sizes and the
browser tools are `kept-look.test.ts`'s). The e2e
`playwright-tests/splat-trainer.spec.js` loads the page through it in
every mode, on a phone, and with a coarse and a fine pointer on a Linux
computer with a touch screen; `playwright-tests/splat-trainer-gpu.spec.js` runs the
default GPU trainer with a stand-in Splat.js and reads its stored log,
and opens the walk in the viewer by the page's own link.
