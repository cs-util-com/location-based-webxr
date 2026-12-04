# Process references left in `src/utils/qr-payload/`

- **What:** the comments and sidecars of `src/utils/qr-payload/` lost their
  plan section references, but other references to the process that built
  them remain: decision codes, benchmark phase and milestone labels, and
  section signs that point at a document the reader does not have.
- **Where** (counted on 2026-12-04, about 50 lines in 24 files): mostly
  `qr-payload-benchmark.test.ts`, `qr-size-estimator.test.ts`,
  `qr-code-origin.ts` and its sidecar, `qr-code-id.ts`, `qr-print-plan.ts`
  and their sidecars and tests.
- **Why it matters:** the "Writing" rule of `AGENTS.md`; a reader can follow
  none of these labels.
- **Suggested change:** one text-only sweep of the directory that keeps
  each fact in plain words, leaving the RFC section signs alone.
