# splat-main.ts

## Purpose

Entry of the splat trainer page (`splat/index.html`): chooses the trainer
from the address (`trainer-choice.ts`), creates the page store with the
real recording reader and window planner, mounts the page, and probes the
graphics card.

## Behaviour

- By default - the GPU trainer (`gpu-trainer.ts`): the real probe,
  photos read with `readRecordingPhotos`, one worker per stretch started
  by `spawnTrainerWorker` (no Referer reaches the CDN).
- `?trainer=practice` - the practice trainer on the window's timers, with
  `pace`, `gpu` and `lost` from the address and painted practice pictures.
- `?trainer=phone` - the GPU trainer and the window plan with
  `phoneSettings` of the address's values (`trainer-defaults.ts`).
- The reader's progress (`readSplatInputs`'s `onProgress`) reaches the
  store, which shows it as the read bar.
- The page refuses, and nothing is probed, when `refusesDevice`
  (`trainer-device.ts`) says so: a window at most 700 px wide for both
  trainers, and a phone, tablet or headset of any width for the real one;
  with the phone's address it refuses none.
- The walked line breaks at the planner's own jump speed, so it breaks
  where the stretches do.
- Saving writes through the framework's `writeFileOrAbort`, or downloads
  with `downloadBlob` where there is no save dialog.
- The real trainer's runs are logged on every device: `createRunRecorder`
  stands around the reader, the plan and the trainer and hears each save
  (`onSave`), and the page offers the log. Its facts (settings, browser, window, graphics card) are read
  once when the page opens, not on a device it refuses; the WebGL context
  the card's name comes from is given back at once.
- The finished stretches are handed to the viewer page when it asks
  (`offerWalk`, `partsToLookAt`), for as long as this page is open. In a
  browser that cannot hand them over (`canHandOver`) there is no "Look at it".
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
  (`kept-look.ts`: a 480 px picture for the tile, a 1200 px JPEG for the
  loupe), and the page decodes that JPEG with `createImageBitmap` when
  the loupe opens.

## Tests

No unit test of its own: it only wires tested modules (the sizes and the
browser tools are `kept-look.test.ts`'s). The e2e
`playwright-tests/splat-trainer.spec.js` loads the page through it in
every mode, and with a coarse and a fine pointer on a Linux computer with
a touch screen; `playwright-tests/splat-trainer-gpu.spec.js` runs the
default GPU trainer with a stand-in Splat.js and reads its stored log,
and opens a finished stretch in the viewer by the page's own link.
