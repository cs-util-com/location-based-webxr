# Process references left in `src/utils/qr-payload/`

- **What:** the comments and sidecars of `src/utils/qr-payload/` lost their
  plan section references, but other references to the process that built
  them remain: decision codes, benchmark phase and milestone labels,
  section signs, and paths into the private docs repository, all pointing
  at a document the reader does not have.
- **Where** (counted on 2026-12-04, about 90 lines in 34 files):
  - first the print path: `qr-print-pdf.ts`, its sidecar and three tests,
    and `pdf-text.*`, with polish-round, decision and review-finding labels;
    seven of them are `describe`/`it` titles that print in every test run,
    so they are the first thing to sweep;
  - then `qr-payload-benchmark.test.ts`, `qr-size-estimator.test.ts`,
    `qr-launch-url.*` (a decision code, a dated plan and a review number),
    `qr-code-origin.ts` and its sidecar, `qr-code-id.ts`, `qr-print-plan.ts`
    and their sidecars and tests;
  - a separate class, and the worse one: 11 lines in 11 files still spell
    out a path into the private docs repository (`qr-launch-url.*`,
    `qr-code-origin.*`, `qr-code-id.*`, `qr-print-plan.*`, two tests and
    `base32up.ts.md`).
- **Why it matters:** the "Writing" rule of `AGENTS.md`; a reader can follow
  none of these labels.
- **Suggested change:** one text-only sweep of the directory that keeps
  each fact in plain words, leaving the RFC section signs alone.
