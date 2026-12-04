# A replan's ramp sized for another cruise - followup

Status: open. Filed 2026-12-04.

A replan's speed ramp must be sized for the cruise its path actually
flies, or the camera's speed jumps inside a ramp that is too short.
`clampedTiming` now does this for a duration clamped to `minDurationMs` or
`maxDurationMs`. Three related cases are still open.

## An explicit duration on `retargetFlight`

- `retargetFlight` plans with `durationMs: options.durationMs ??
timing.durationMs` but always with `timing.rampMs` and
  `timing.rampFromShare`.
- A caller's own `durationMs` therefore flies a cruise that the ramp was
  not sized for: the same kind of jump as the clamped case, without a clamp.
- Not reachable today: the only caller, `pin-flight.ts`, passes no
  `durationMs`.
- Suggested fix: run a caller's duration through the same resizing as a
  clamped one (or reject it), with a test of a replan in a ramp that gives
  an explicit duration.

## Chained replans inside a clamped flight's ramp

- A replan inside the ramp of a flight whose duration was clamped jumps by
  up to 17 % in the camera's speed (measured in a scratch probe).
- The code before the clamp fix does the same, so the fix did not cause
  it.
- No property covers a replan of a replanned flight.
- Suggested next step: a property over chains of two or three replans,
  then the fix it finds.

## A replan inside the first replan's join

- A replan inside the join of an earlier replan measured jumps of about
  150 % in the same scratch probe.
- Not confirmed as a defect: it may be the join's blend between two paths
  that the one-sided step reads as a jump. Confirm with the chained-replan
  property above before fixing anything.
