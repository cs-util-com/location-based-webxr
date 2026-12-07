# Process references left in `src/ar/`

- **Status:** process labels done; dated design-doc names left (below).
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
  letter tied to such a name in `occupancy-mesher.*`. A later sweep of dated doc
  names on main cut most of them. In `src/ar/` the doc-pointer shapes of
  `tests/repo-config/private-doc-titles.test.js` still match 130 lines in 90
  files, naming about 45 distinct docs, none of them in this repository, so a
  reader cannot follow them either. This sweep left them alone: it covered
  process labels, and a doc name is a pointer outside the repo, a separate
  class with its own guard. The next step is one pass that replaces each name
  with the fact it stood for. The same pass covers the bare plan pointers
  ("the plan", "see the plan's ..." and the like), which that guard does not
  match: 8 comment and sidecar lines in 8 files of `src/ar/` still point at a
  plan this way, and none of those plans is in this repository. This sweep cut
  such pointers only in lines it had already changed, stating the reason in
  place.
- **Why it matters:** the "Writing" rule of `AGENTS.md`; a reader could
  follow none of these labels.
