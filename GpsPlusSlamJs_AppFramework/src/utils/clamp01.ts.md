# `clamp01.ts`

## Purpose

The one `clamp01` in this package: clamps a number into `[0, 1]`.

## Public API

- `clamp01(value: number): number` — total, never throws.
  - In range → unchanged. Below `0` → `0`. Above `1` → `1`.
  - **Non-finite (`NaN`, `±Infinity`) → `0`.**

## Invariants & assumptions

- **The non-finite rule is the point of the module, not an implementation
  detail.** Until 2026-08-24 this package held three copies under one name, and
  they disagreed exactly there:
  - `state/onboarding-guidance.ts` guarded `Number.isNaN`, so `Infinity`
    clamped to `1`;
  - `state/tracking-quality.ts` guarded `Number.isFinite`, so `Infinity`
    collapsed to `0`;
  - `test-utils/elevation-offset-scenarios.ts` was
    `Math.min(1, Math.max(0, x))`, so `NaN` passed straight through.
  - The surviving contract is the strictest of the three. Everything clamped
    here is a **score or a confidence**, and the safe reading of garbage for
    those is "no confidence" — not "full confidence", and certainly not a `NaN`
    that spreads into whatever consumes it.
- **What changed for callers**: nothing on any reachable path, verified rather
  than assumed.
  - `tracking-quality.ts` already used this exact contract.
  - `onboarding-guidance.ts` receives values `tracking-quality` has already
    clamped, so its inputs are finite by construction.
  - `elevation-offset-scenarios.ts` cannot produce one **at all**:
    its Box–Muller draw is `Math.max(rng(), 1e-12)`, an explicit guard against
    the `log(0)` that would make it infinite. An earlier version of this file
    said the case was merely improbable "in practice" — a hedge weaker than
    what the code actually guarantees, which a review corrected.
  - So the unified contract buys **defence in depth**, not a fixed defect. That
    is worth having — a total guard is one the next caller need not analyse —
    but it is a smaller claim than the first draft made.
- **Not exported from the package.** It is an internal one-liner, kept once per
  package as a deliberate copy (shared-helper rule): shared _behaviour_ is
  unified across packages, pure one-liners are not — they may exist once in
  each package that needs them. `GpsPlusSlamJs_Landing` has its own copy for
  that reason.

## Example

```ts
import { clamp01 } from '../utils/clamp01.js';

const confidence = clamp01(rawScore); // 0 for NaN/±Infinity
```

## Tests

`clamp01.test.ts` — the in-range identity, both bounds, and all three non-finite
inputs asserted individually.

`clamp01.property.test.ts` — over arbitrary doubles: the result is always a
finite value in `[0, 1]`, the function is idempotent, and it preserves order
(so clamping cannot swap two scores around).

## Callers

Among others:

- `utils/compass-influence-mapping.ts` (the slider's vote weight, after its
  own non-finite guard) and `utils/percentile.ts` (the percentile `p`, which
  is finite there). Both inputs are finite, so the only change from their
  former inline `Math.min(1, Math.max(0, x))` is that `-0` keeps its sign;
  their tests pin that `-0` still reads as zero.

## Related

- `GpsPlusSlamJs_Landing/src/clamp01.ts` — the sibling copy, same contract.
- Domain-named clamps (`clampDpr`, `clampRad`, `clampPercent`) are deliberately
  NOT folded in here: they carry a domain rule that would move to the call site
  and be forgotten.
