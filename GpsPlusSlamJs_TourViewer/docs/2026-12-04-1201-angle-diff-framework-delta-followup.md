# `angleDiffDeg` and the framework's `bearingDeltaDeg`: one quantity, two boundaries

- **What:** `src/editor3d/gizmo-maths.ts` keeps its own signed bearing
  difference, `angleDiffDeg(a, b)`, in [-180, 180). The framework's
  `utils/bearing-degrees.ts` has `bearingDeltaDeg(a, b)`, in (-180, 180],
  and `angleDiffDeg(a, b)` equals `bearingDeltaDeg(b, a)` everywhere except
  at an exact half turn, where it returns -180 and the framework +180.
  - The framework's `utils/bearing-degrees.ts` records removing this same
    `+ 540` form elsewhere as two conventions for one quantity; `norm360`
    one line above already delegates to the framework.
- **Why it matters:** the shared-behaviour rule of `AGENTS.md` (one
  implementation in `GpsPlusSlamJs_AppFramework/src/utils/`).
- **Effect of switching:** `turnedHeadingDeg` is unchanged (it wraps the
  result, and `heading ± 180` is one bearing). `bentDeg` at an exact half
  turn would clamp to the other end (+max instead of -max); a half turn has
  no signed direction, so either end is as right, but the test in
  `gizmo-maths.test.ts` that pins -180 changes with it.
- **Suggested change:** make `angleDiffDeg(a, b)` return
  `bearingDeltaDeg(b, a)` (or call that directly at its two callers), update
  the boundary assertions and both sidecars.
