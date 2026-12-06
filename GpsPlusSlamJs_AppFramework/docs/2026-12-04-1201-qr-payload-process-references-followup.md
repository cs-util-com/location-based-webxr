# Process references left in `src/utils/qr-payload/`

- **Status:** process labels done; dated design-doc names left (below).
  Comments, sidecars and test titles under
  `src/utils/qr-payload/` no longer carry decision codes, benchmark phase,
  hypothesis, milestone, polish-round or review-finding labels, or plan
  section signs. Each fact stays in plain words; where a value rested on a
  decision, the comment now gives the reason (EC level Q for print
  robustness, strict version equality with the `qrcode` oracle, a distinct
  id per printed code). No comment or sidecar names a path in another
  repository any more, except the dated doc names listed below.
- **What stays, and why:**
  - RFC 4648 section signs, which point at a public standard;
  - the benchmark's candidate and corpus names (`A0`-`A7`, `C1`-`C5`):
    they are keys in the benchmark's code and its results table, not
    process labels.
- **What is left, and why:** names of dated design docs ("QR-pose plan
  2026-08-25") that are not in this repository; the `src/ar/` note counts
  them for both directories and says why this sweep left them.
- **Why it matters:** the "Writing" rule of `AGENTS.md`; a reader could
  follow none of these labels.
