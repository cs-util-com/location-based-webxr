# Bearing wrap copies: a guard for the inline double-mod - followup

Status: open. Filed 2026-12-04 from the review of the change that replaced
inline `((x % 360) + 360) % 360` copies with `normalizeBearingDeg`
(`src/utils/bearing-degrees.ts`). It is an improvement, not a defect, so it
was not folded into that change.

## The gap

- `tests/repo-config/duplicate-helpers.test.js` finds copies by function
  name, so an unnamed inline expression stays invisible. That is how the
  copies replaced in that change went unnoticed.
- The change left some double-mods in place on purpose:
  - sites whose input is a fresh `atan2` result (the bare form rounds the
    last-bit noise, for example 89.99999999999999 to 90, and the helper
    does not);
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
