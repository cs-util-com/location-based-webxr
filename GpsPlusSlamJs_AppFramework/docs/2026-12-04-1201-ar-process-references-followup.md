# Process references left in `src/ar/`

- **What:** the sun check's controller (`ar/sun-check.ts`, its sidecar and
  test) lost its review and plan labels, but the same kind of label is in
  most of the directory: review finding numbers, milestone names and plan
  section signs that point at a document the reader does not have.
- **Where** (counted on 2026-12-04 with
  `git grep -n "review finding\|plan §" src/ar/`: 227 lines in 91 files):
  - the sun check's siblings first, since they share its vocabulary:
    `sun-check-geometry.*` and `sun-marker.*` with their sidecars and tests;
  - then `ar/qr/` (the largest share: `qr-fused-pose.*`,
    `qr-multi-view-pose.*`, `qr-motion.*`, `qr-zxing.sweep.test.ts`) and
    `depth-occluder.*`, `image-capture.*`.
- **Why it matters:** the "Writing" rule of `AGENTS.md`; a reader can follow
  none of these labels.
- **Suggested change:** a text-only sweep per area that keeps each fact in
  plain words, describe and it titles first, since they print in every
  test run.
