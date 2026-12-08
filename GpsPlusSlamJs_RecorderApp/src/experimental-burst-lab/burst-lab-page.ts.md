# `burst-lab-page.ts` (EXPERIMENTAL)

## Purpose

DOM side of `experimental-burst-photo-lab.html`: the Start AR and Capture
burst buttons, the four settings (frames, crop, scale, frame spacing), the
status line, the 1:1 scrollable result viewer (1x/2x/4x nearest-neighbour
zoom and in-place single/merge toggle), the summary list, and the Save
burst button.

## Public API

- `createBurstLabPage(document)` returns the view, the overlay root,
  `settings` and `connect`.
  - `view.status(text, tone)`, `view.setState(state)`,
    `view.showResult(result)`, and `view.setSaving(saving)`.
  - `settings()` reads the selects as `{ frames, cropSize, scale, spacingMs }`.
  - On creation and on each change of a budget-affecting select (`frames`,
    `crop`, `scale`), every option that would take the merge over the
    memory budget (`withinLabBudget`, with the other two settings as
    selected) is disabled.
  - `connect({ toggle, capture, save })` wires the three buttons.
- `LabState`: `checking`, `unavailable`, `idle`, `starting`, `running`,
  `capturing`, `merging`. Each sets both button labels and enabled states;
  all four settings and Save burst are locked while capturing and merging.

## Invariants

- A tap on the panel never reaches the AR scene (`beforexrselect` is
  cancelled).
- Without a 2D canvas context `showResult` throws and the results block
  stays hidden: two blank canvases would pass for a result. The session
  shows the throw as a failed merge.
- Both canvases size to `pixelDimension * zoom` CSS pixels with
  `image-rendering: pixelated`; toggling between merged and single flips
  `hidden` in place while preserving `#bl-viewer`'s `scrollLeft` and
  `scrollTop`.
- Save burst stays disabled until a result exists, and locks with label
  `Saving...` while an export is in flight.

## Tests

- `burst-lab-page.test.ts`, against the real markup (including the
  viewport meta check without `user-scalable=no`).
