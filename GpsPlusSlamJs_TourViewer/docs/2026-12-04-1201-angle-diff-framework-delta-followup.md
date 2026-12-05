# `angleDiffDeg` and the framework's `bearingDeltaDeg`: one quantity, two boundaries
nStatus: done.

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
- **Done:** `angleDiffDeg(a, b)` returns `bearingDeltaDeg(b, a)`; its
  export and signature stay, as the property tests and the two callers use
  it. The half-turn assertions in `gizmo-maths.test.ts` changed with it
  (-180 to +180, written first and seen failing), and a new case pins a
  half-turn bend at +max (it was -max) and a half-turn heading (unchanged).
  Both sidecars say a half turn lands on +180.
