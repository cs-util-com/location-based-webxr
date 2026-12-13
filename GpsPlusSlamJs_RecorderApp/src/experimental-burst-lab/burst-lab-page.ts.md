# `burst-lab-page.ts` (EXPERIMENTAL)

## Purpose

DOM side of `experimental-burst-photo-lab.html`: the Start AR and Capture
burst buttons, the five settings (frames, crop, scale, frame spacing,
method at 1x), the
status line, the 1:1 scrollable result viewer (one image pixel per CSS
pixel at zoom 1x, not per device pixel; 1x/2x/4x nearest-neighbour
zoom and in-place single/merge toggle), the summary list, and the Save
burst button.

## Public API

- `createBurstLabPage(document)` returns the view, the overlay root,
  `settings` and `connect`.
  - `view.status(text, tone)`, `view.setState(state)`,
    `view.showResult(result)`, `view.setSaving(saving)`, and
    `view.dropBurst()` (a new capture dropped the last burst: Save stays
    off until the next `showResult`).
  - `settings()` reads the selects as `{ frames, cropSize, scale, spacingMs, merge }`;
    `cropSize` is `'whole'` (default: the whole WebXR camera image) or
    256, 512 or 768;
    `merge` is `denoise` (default: the sharpest single frame denoised
    then sharpened) or `robust` (the robust merge); any other value reads
    as `denoise`.
  - On creation and on each change of a budget-affecting select (`frames`,
    `crop`, `scale`, `merge`), every option that would take the burst's
    peak over the memory budget (`withinLabBudget`, with the other
    settings as selected) is disabled, and `#bl-budget` says which and
    why. The note reads `Off, over the lab's memory budget of 300 MB:
    <option label>: about N MB; ...` and is hidden when nothing is off.
    At the default (8 whole frames, 1x, denoise) 2x and the robust merge
    are off; 16 whole frames with the denoise stay on.
  - `connect({ toggle, capture, save })` wires the three buttons.
- `LabState`: `checking`, `unavailable`, `idle`, `starting`, `running`,
  `capturing`, `merging`. Each sets both button labels and enabled states;
  all five settings and Save burst are locked while capturing and merging.
  Capture burst is also off while a save runs, in any state: the save
  holds the burst it packs, and a new burst next to it would be over the
  memory budget.
  The merge select adds no async work (the merge already runs behind the
  `merging` state), so it needs no in-progress state of its own.

## Invariants

- A tap on the panel never reaches the AR scene (`beforexrselect` is
  cancelled).
- Without a 2D canvas context `showResult` throws and the results block
  stays hidden: two blank canvases would pass for a result. The session
  shows the throw as a failed merge.
- Both canvases size to `pixelDimension * zoom` CSS pixels with
  `image-rendering: pixelated` ("1:1" means CSS pixels: a phone with a
  device pixel ratio of 3 shows each image pixel on 3 x 3 screen pixels).
  Toggling between merged and single flips `hidden` in place; both have
  the same CSS size, so `#bl-viewer` shows the same scene pixels.
- Save burst stays disabled until a result exists and while capturing or
  merging, and locks with label `Saving...` while an export is in flight;
  Capture burst is off for as long, and comes back with the state's own
  setting when the save ends.

## Tests

- `burst-lab-page.test.ts`, against the real markup (including the
  viewport meta check without `user-scalable=no`).
