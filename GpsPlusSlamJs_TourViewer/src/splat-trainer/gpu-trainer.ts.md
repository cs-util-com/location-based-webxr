# gpu-trainer.ts

## Purpose

What of a stretch the graphics card can train, and how good a finished run is.
The training itself is the live page's (`../splat-live/live-trainer.ts`).

## Public API

- `jobForCard(inputs, planned, settings, limits) -> { kind: "fits", job, fewer } |
{ kind: "too-small", detail }` - the stretch's job (`planWindowJob`) with fewer
  photos where the card cannot hold them all (`fewer` says how many, else null)
  and the photo memory it allows (`photoBudgetBytes`). `limits` are the adapter's,
  undefined where it reports none: then nothing is left out and no budget is sent.
- `judgeGpuRun(heldOutDb, { goodHeldOutDb, weakHeldOutDb }) -> { verdict, reasons }`.

## Invariants & assumptions

- **Taking fewer photos:** trained and held out in the share they had, each spread
  evenly. Only when fewer than `minFrames` are left to train on it is `too-small`.
  A stretch with more than `maxFrames` photos to train on is thinned the same way:
  held-out photos lie in the same memory.
- **The smallest photo that counts** is the larger of the settings' `minShortSidePx`
  and Splat.js's own floor (`SPLAT_JS_MIN_TRAIN_DIM`, on the longer side), since no
  photo is shrunk below that.
- Limits that cannot be read give no budget. Photo sizes that cannot be judged keep
  the budget and leave out nothing; the two are separate steps for that reason.
- The card's limits are the adapter's, and they are the device's too: the trainer
  requests its device with the adapter's `maxStorageBufferBindingSize` and
  `maxBufferSize`, each capped at 4 GiB. A trainer that did not (the WebGPU defaults
  are 128 MiB per binding) would change this.
- **Only what the card allows in one buffer and one binding is refused beforehand.**
  How much graphics memory is free no browser tells.
- **The verdict is provisional:** held-out sharpness of at least `goodHeldOutDb`
  (20 dB) is good, of at least `weakHeldOutDb` (16 dB) weak, below that poor; without
  a photo to check it on it is weak. It is laxer than the stricter bars the trainer
  aims for (good at 21 dB held out and 27 dB at the camera with SSIM 0.70; not good
  under 19 dB held out or 25 dB at the camera). 16-21 dB for "weak" and 19-22 dB for
  "good" are plausible; a judge measured against people's ratings decides.

## Tests

`gpu-trainer.test.ts`, on a synthetic recording: a card that holds too few photos,
the budget of a card with the usual limits (192 MiB for a 128 MiB binding), the
budget kept when the photo size cannot be judged, none on a card of unknown limits,
fewer photos and all of them on either side of the smallest size, `maxFrames`, and
the thresholds.
