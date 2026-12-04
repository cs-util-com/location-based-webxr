# Bearing wrap copies: a guard for the inline double-mod - followup

Status: open. Filed 2026-12-04.

The duplicate-helper guard cannot see an inline
`((x % 360) + 360) % 360`, so copies of `normalizeBearingDeg`
(`src/utils/bearing-degrees.ts`) can land unnoticed. Most were replaced by
the helper; the ones below stay on purpose, and nothing checks for a new one.

## The gap

- `tests/repo-config/duplicate-helpers.test.js` finds copies by function
  name, so an unnamed inline expression stays invisible. That is how the
  replaced copies went unnoticed.
- The change left some double-mods in place on purpose:
  - sites whose input is only ever a fresh `atan2` result (the bare form
    rounds the last-bit noise, for example 89.99999999999999 to 90, and the
    helper does not; an inspector test pins the rounded 90). The Tour Viewer's
    `norm360` is not one of them: it also wraps stored headings and sums,
    so it now calls the helper;
  - the OSM library and the design-system `preset-glide.js`, which cannot
    import the framework;
  - test oracles, which stay independent of the code they check.
- So a new copy can land again without any check seeing it.

## Suggested fix

- Add an expression-level case to `duplicate-helpers.test.js`: flag
  `% 360) + 360) % 360` (and its whitespace variants) outside
  `bearing-degrees.ts`.
- Keep an allowlist with one reason per entry: the cases listed above.
- Against it: a text match is brittle (`% 360.0`, another modulus, a split
  line) and the allowlist must admit test oracles by design, so the guard
  may be noisy. Weigh that before adding it.
