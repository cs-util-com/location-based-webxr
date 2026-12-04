# Process references left in `src/ar/`

- **What:** the sun check's controller (`ar/sun-check.ts`, its sidecar and
  test) lost its review and plan labels, but the same kind of label is in
  most of the directory: review finding numbers, milestone and polish-round
  names, decision codes, plan section signs, and paths into the private
  docs repository, all pointing at a document the reader does not have.
- **Where** (counted on 2026-12-04 under `src/ar/`): 372 lines in 128 files
  carry a finding, plan-section, milestone or decision label, and 86 lines
  in 59 files spell out a private document path.
  - the sun check's siblings first, since they share its vocabulary:
    `sun-check-geometry.*` and `sun-marker.*` with their sidecars and tests
    (both sidecars also carry a private path);
  - then `ar/qr/` (the largest share: `qr-zxing.sweep.test.ts`,
    `qr-fused-pose.*`, `qr-multi-view-pose.*`, `qr-motion.*`) and
    `depth-occluder.*`, `image-capture.*`.
- **Why it matters:** the "Writing" rule of `AGENTS.md`; a reader can follow
  none of these labels.
- **Suggested change:** a text-only sweep per area that keeps each fact in
  plain words, describe and it titles first, since they print in every
  test run.
