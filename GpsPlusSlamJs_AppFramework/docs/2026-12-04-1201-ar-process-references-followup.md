# Process references left in `src/ar/`

- **Status:** process labels done; doc names (dated and undated) and bare
  plan pointers left (below).
  Comments, sidecars and test titles under `src/ar/` no longer carry finding
  numbers, milestone or polish-round names, decision codes, plan section signs
  or plan item, note and open-topic labels. Each fact stays in plain words;
  where a value rested on a decision, the comment now gives the reason or the
  date. No comment or sidecar names a path in another repository any more,
  except the dated doc names counted below, some of them written as a
  `docs/` path.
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
  - the mint candidates `(a1)`, `(a2)` and `(a3)` in `qr-anchor-mint*`:
    `qr-anchor-mint.start-at-code.test.ts` defines all three, each use is
    glossed, and `a2`/`a3` are identifiers in that test;
  - the tracking-recovery `Case 1` and `Case 2`, which `webxr-session.ts`
    defines where it uses them;
  - domain words: the tour game checker's `findings`, a game's `round 1`,
    the camera frame source as the single cadence `owner`, and
    "mode-finding" in the rotation mean;
  - math symbols and outside version numbers: `P00`/`P11`, `G1`/`G2`/`G12`,
    `P0`, three.js `r184`/`r158` and three.js issue 33404.
- **What is left, and why:** names of dated design docs ("QR perf plan
  2026-09-23", a replay-mode doc by its dated file name), and the one option
  letter tied to such a name in `occupancy-mesher.*`. Most dated doc names
  were cut since; none of the docs still named is in this repository, so a
  reader cannot follow them either. Two counts size what is left in
  `src/ar/`:
  - the shapes of `tests/repo-config/private-doc-titles.test.js` (its own
    `scanCleaned`, run over `src/ar/` alone) match 129 lines in 90 files;
  - a further 48 lines in 39 files name a doc by a title with an upper-case
    word, which that guard misses (its "Limits"): "QR near-frontal pose
    plan" (26 lines, most in `qr/`), "DOM hardcoding audit", "QR size
    consensus plan", "QR perf plan", "recorder live-QR plan", "QR-pose
    plan", "QR-size-accuracy plan" and "Tour Viewer station blocks plan".
    Three of these titles (QR perf, QR near-frontal pose and QR-pose) also
    stand with their date right after "plan" on further lines; the guard
    matches those, so they fall in the first count, and the 48 are the
    lines without a date. Clearing the guard's matches alone would leave these lines behind, so
    `src/ar/` leaves the guard's `pending` list only once both counts are
    zero.

  These names stayed when the process labels were cut: a doc name is a
  pointer outside the repo, a separate class with its own guard. The next
  step is one pass that replaces each name with the fact it stood for. The
  same pass covers the bare plan pointers ("the plan", "see the plan's ..."
  and the like), which that guard does not match: 8 comment and sidecar
  lines in 8 files of `src/ar/` still point at a plan this way, and none of
  those plans is in this repository. Such pointers were cut only in lines
  already being changed, with the reason stated in place.

- **Why it matters:** the "Writing" rule of `AGENTS.md`; a reader could
  follow none of these labels.
