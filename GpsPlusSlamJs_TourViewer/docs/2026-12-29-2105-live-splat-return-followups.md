# A live splat run that comes back: what is left open

The live splat page keeps its run in the browser and goes on with it after a crash
(`src/splat-live/run-keeper.ts.md`). Not done, or not checked:

- **A splat that ends the page by being shown.** The next visit shows it by itself. Were
  that what kills the page, each visit would end the same way, and only clearing the site's
  data would help. Not seen so far: the same splat was in the picture before, with the
  trainer beside it. A way out: note the showing before it, and offer the start page after
  two that did not finish.
- **The colour terms' first steps after going on.** The trainer counts the running averages
  of place, size, turn and opacity from the step it goes on at (`adamT0`). For the colour
  terms (`_shAdamBias` in `splat-js/trainer.js`) it uses the whole run's step, as the
  original does. So their first steps are up to about three times as large as meant. What
  was measured of going on from a file was measured with this; a change needs a run on a
  graphics card.
- **Lost at going on:** the running averages and the splats too faint to be seen. The
  loss in sharpness was measured only for a plan that had ended and was made longer. The
  trainer has a switch against it (`opts.lrWarmup` in `splat-js/trainer.js`) that going on
  does not set; a value needs a comparison on a graphics card, early and late in the plan.
- **On a phone:** how long 60 MB take to be written, whether the picture stutters meanwhile,
  and whether a write that begins as the page is hidden still ends.
- **A save without a save dialog.** Such a browser does not say whether a download arrived,
  and what was stored is deleted once it was handed over. Keeping it until the next run's
  first splat would be safer, but the page would then offer a splat that was saved.

## What is stored

Measured in desktop Chromium, three runs each, random data:

- 150 photos of 250 kB with the job: 37.6 MB in 0.1 s, 91 kB of it text.
- The splat as PLY: 14.9 MB for 60,000 splats, 24.8 MB for 100,000, 62.0 MB for 250,000,
  in 0.1 to 0.2 s. The page was never held up for more than 18 ms.
- At most about 162 MB while a splat is written, and twice the photos when another
  recording takes over.
