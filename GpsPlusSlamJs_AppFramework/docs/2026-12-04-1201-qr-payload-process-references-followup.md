# Process references left in `src/utils/qr-payload/`

- **Status:** process labels done; two design-doc names and one origin tag
  left (below).
  Comments, sidecars and test titles under
  `src/utils/qr-payload/` no longer carry decision codes, benchmark phase,
  hypothesis, milestone, polish-round or review-finding labels, or plan
  section signs. Each fact stays in plain words; where a value rested on a
  decision, the comment now gives the reason (EC level Q for print
  robustness, strict version equality with the `qrcode` oracle, a distinct
  id per printed code). No comment or sidecar names a path in another
  repository any more, except the two doc names listed below.
- **What stays, and why:**
  - RFC 4648 section signs, which point at a public standard;
  - the benchmark's candidate and corpus names (`A0`-`A7`, `C1`-`C5`):
    they are keys in the benchmark's code and its results table, not
    process labels.
- **What is left, and why:**
  - two doc names that match none of the shapes of
    `tests/repo-config/private-doc-titles.test.js`: "the QR-pose plan" in
    `qr-launch-url.ts`, and "QR payload benchmark follow-up" in
    `qr-launch-url.test.ts` (with its 2026-07-05 date) and in
    `qr-launch-url.property.test.ts` (without it). Neither doc is in this
    repository. An upper-case word in a title and a date after the type
    word are gaps that guard names under "Limits", so it holds this
    directory at zero of the shapes it matches, not at zero doc names;
  - the origin tag "(Tour Viewer feedback)" on the Drive short form, in
    `qr-launch-dispatch.ts`, its sidecar and test, and in `qr-launch-url.ts`
    and its test: it says where the feature came from, not why it exists,
    and the reason is already beside it (a Drive tour prints one QR version
    smaller).
  - One pass like the one the `src/ar/` note describes replaces each of
    these with the fact it stood for.
- **Why it matters:** the "Writing" rule of `AGENTS.md`; a reader could
  follow none of these labels.
