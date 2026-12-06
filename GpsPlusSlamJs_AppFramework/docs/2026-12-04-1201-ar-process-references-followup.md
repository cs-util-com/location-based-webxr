# Process references left in `src/ar/`

- **Status:** done. Comments, sidecars and test titles under `src/ar/` no
  longer carry finding numbers, milestone or polish-round names, decision
  codes or plan section signs. Each fact stays in plain words; where a value
  rested on a decision, the comment now gives the reason or the date. Paths
  into other repositories were already gone.
- **What:** the sun check's controller (`ar/sun-check.ts`, its sidecar and
  test) lost its review and plan labels first; the same kind of label was in
  most of the directory, each pointing at a document the reader does not
  have.
- **What stays, and why:**
  - code strings and table headers that only look like labels: the
    `'[occupancy-mesh F3 harness]'` log tag in
    `occupancy-mesher.perf.test.ts` and the `M2` column of the
    `qr-zxing.sweep.test.ts` table (the comments now call it "the `M2`
    column's pick");
  - domain words: the tour game checker's `findings`, a game's `round 1`,
    the camera frame source as the single cadence `owner`, and
    "mode-finding" in the rotation mean;
  - math symbols and outside version numbers: `P00`/`P11`, `G1`/`G2`/`G12`,
    `P0`, three.js `r184`/`r158` and three.js issue 33404;
  - references to a dated design doc by name ("QR perf plan 2026-09-23"),
    which a reader can find in the docs folder.
- **Why it matters:** the "Writing" rule of `AGENTS.md`; a reader could
  follow none of these labels.
