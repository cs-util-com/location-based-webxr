# Process references left in `src/utils/qr-payload/`

- **Status:** process labels done; three design-doc names, one origin tag
  and four bare plan pointers left (below).
  Comments, sidecars and test titles under
  `src/utils/qr-payload/` no longer carry decision codes, benchmark phase,
  hypothesis, milestone, polish-round or review-finding labels, or plan
  section signs. Each fact stays in plain words; where a value rested on a
  decision, the comment now gives the reason (EC level Q for print
  robustness, strict version equality with the `qrcode` oracle, a distinct
  id per printed code). No comment or sidecar names a path in another
  repository any more, except the three doc names listed below.
- **What stays, and why:**
  - RFC 4648 section signs, which point at a public standard;
  - the benchmark's candidate and corpus names (`A0`-`A7`, `C1`-`C5`):
    they are keys in the benchmark's code and its results table, not
    process labels.
- **What is left, and why:**
  - three doc names that match none of the shapes of
    `tests/repo-config/private-doc-titles.test.js`: "the QR-pose plan" in
    `qr-launch-url.ts`, "QR payload benchmark follow-up" in
    `qr-launch-url.test.ts` (with its 2026-07-05 date) and in
    `qr-launch-url.property.test.ts` (without it), and "(benchmark plan)" in
    `utf8.ts.md`. No doc of any of them is in this repository. That guard
    misses a title with an upper-case word and a title with no "the"
    before it, both named under its "Limits"; the date on the second one
    escapes it because its dated shapes want the date before the title or
    right after the word "plan", not after another type word. So it holds
    this directory at zero of the shapes it matches, not at zero doc
    names;
  - the origin tag "(Tour Viewer feedback)" on the Drive short form, in
    `qr-launch-dispatch.ts`, its sidecar and test, and in `qr-launch-url.ts`
    and its test: it says where the feature came from, not why it exists.
    Two of the five sites state the reason beside it (a Drive tour prints
    one QR version smaller than the full link): `qr-launch-url.ts` and
    `qr-launch-dispatch.test.ts`. The pass that cuts the tag carries that
    fact to the other three, whose neighbouring words give a different one;
  - four bare pointers at an unnamed plan, which no guard shape matches:
    "(and the plan) stop at v25" in `qr-size-estimator.ts`, "the plan
    requires `null`" in `qr-size-estimator.test.ts`, "the plan-mandated
    monotonicity" in `qr-size-estimator.property.test.ts`, and "cost a
    round of planning" in `qr-quiet-zone.ts`. Each is a sentence away from
    its fact (the capacity table stops at v25, `null` rather than a throw is
    the contract, monotonicity is the invariant), and the last reads
    complete without its final clause.
  - One pass like the one the `src/ar/` note describes replaces each of
    these with the fact it stood for.
- **Why it matters:** the "Writing" rule of `AGENTS.md`; a reader could
  follow none of these labels.
