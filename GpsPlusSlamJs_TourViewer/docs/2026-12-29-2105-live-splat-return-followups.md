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

## A long walk in several splats: what is left open

- **Finished splats do not stay in the picture.** Each takes about 38 MB on the page and as
  much on the card at 400,000 splats (`src/splat-view/splat-layer.ts.md`), beside a trainer that
  has the photos there too. How much of that a phone has was not measured, so the picture goes
  on to the next one. A way: after the end, when no trainer runs, show those the phone can hold.
- **The seams of a joined export:** see "The joined export is softer" below. Whether 35 degrees
  and cubes of 1 m (`src/splat-live/joined-splat.ts.md`) are the best choice is open.
- **The words after a stop offer a reload "to go on" also where the recording could not be
  stored.** The finished splats are there after it, the others are not made. The keeper knows
  whether the recording is stored, the page's state does not. Rare: the storage has to be too
  small for the recording, and the run has to stop.
- **What is made of a walk is held twice.** The pieces' summaries and why one was left out are
  in `live-run.ts` beside their files, their numbers in the page's state. Both change at the
  same five places. A way: summaries and reasons into the state, only the files outside.
- **A piece that begins while the page is hidden counts for the times,** which only happens when
  the one before failed there. The next walk may then be told too many minutes.
- **Not measured on a phone:** the time a walk takes against what was said before it, the
  warmth of a phone after an hour, how long the recording takes to be written, and joining
  four full splats, for which 256 MB is a guess.
- **A recording of more than 200 MB is read where it lies** (`file-in-memory.ts`), for as long as
  splats are to come. If it is moved or deleted meanwhile the ones after that are left out,
  though a copy is in the browser's storage. A way: read that copy then.
- **The recording's readings stay in memory for the whole run,** depth readings among them. They
  could be read again for each splat, for a few seconds each.

## What is stored

Measured in desktop Chromium, three runs each, random data:

- 150 photos of 250 kB with the job: 37.6 MB in 0.1 s, 91 kB of it text.
- The splat as PLY: 14.9 MB for 60,000 splats, 24.8 MB for 100,000, 62.0 MB for 250,000,
  in 0.1 to 0.2 s. The page was never held up for more than 18 ms.
- At most about 162 MB while a splat is written, and twice the photos when another
  recording takes over.

Of a long walk, calculated from the numbers above for splats of 250,000 (62 MB as PLY) and
photos of 250 kB; a piece trains on 300 photos at most. The most is there when the last splat
is first stored: the others, the recording, the photos of the last one, and its splat.

- **4 splats:** 1200 photos in the recording (300 MB): 623 MB at the most, 248 MB when all are
  finished. With 150 photos a piece 436 MB at the most.
- **10 splats:** 3000 photos in the recording (750 MB): 1.45 GB at the most, 620 MB when all are
  finished. With 150 photos a piece 1.03 GB at the most.
- A finished splat keeps one photo and its text, under 1 MB. Its other photos, up to 75 MB, go
  with the write of its last state, and the recording once the last splat is on its way.

## The joined export is softer than the pieces it comes from

- **Measured:** one walk of 169 m in 6 pieces, 3,000 steps each, recorded camera positions. At 30 photo positions the joined file and the position's own piece were drawn over a signal colour. Clearly see-through area: 0 to 9 % of the picture for the joined file, 0 to 13 % for the own piece, so joining tears no large holes.
- **Seen in the same pictures:** splats of a neighbouring piece lie as blurred patches over what the own piece shows sharply. The saved zip is not affected: it keeps every piece whole.
- **Provisional:** one recording, few steps, recorded positions. Calculated positions put the pieces on one another more exactly and may remove most of it, so measure with them before changing the rule for which piece keeps a splat.
