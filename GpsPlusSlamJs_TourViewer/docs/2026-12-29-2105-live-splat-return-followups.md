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
  loss in sharpness was measured only for a plan that had ended and was made longer.
- **On a phone:** how long 60 MB take to be written, whether the picture stutters meanwhile,
  and whether a write that begins as the page is hidden still ends.
