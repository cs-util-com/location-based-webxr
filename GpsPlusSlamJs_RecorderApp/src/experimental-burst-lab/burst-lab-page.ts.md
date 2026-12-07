# `burst-lab-page.ts` (EXPERIMENTAL)

## Purpose

DOM side of `experimental-burst-photo-lab.html`: the Start AR and Capture
burst buttons, the three settings, the status line and the result (two
canvases and the summary list).

## Public API

- `createBurstLabPage(document)` returns the view, the overlay root,
  `settings` and `connect`.
  - `view.status(text, tone)`, `view.setState(state)` and
    `view.showResult(result)`.
  - `settings()` reads the selects as `{ frames, cropSize, scale }`.
  - On creation and on each change of a select, every option that would
    take the merge over the memory budget (`withinLabBudget`, with the
    other two settings as selected) is disabled.
  - `connect({ toggle, capture })` wires the two buttons.
- `LabState`: `checking`, `unavailable`, `idle`, `starting`, `running`,
  `capturing`, `merging`. Each sets both button labels and enabled states;
  the settings are locked while capturing and merging.

## Invariants

- A tap on the panel never reaches the AR scene (`beforexrselect` is
  cancelled).
- Without a 2D canvas context `showResult` throws and the results block
  stays hidden: two blank canvases would pass for a result. The session
  shows the throw as a failed merge.

## Tests

- `burst-lab-page.test.ts`, against the real markup.
