# A replan's ramp sized for another cruise - followup

Status: done. Filed 2026-12-04, closed 2026-12-05.

A replan's speed ramp must be sized for the cruise its path actually
flies, or the camera's speed jumps inside a ramp that is too short.
`clampedTiming` does this for a duration clamped to `minDurationMs` or
`maxDurationMs`. The three cases this note left open are closed; what each
turned out to be is in `src/flight-replan.ts.md`.

## An explicit duration on `retargetFlight`

- Closed by rejecting it: `retargetFlight` takes a flight's options
  without `durationMs` (`ReplanOptions`), so a replan's duration is always
  its own and its ramp is sized for it.
- Resizing a caller's duration was not an option: a braking replan cannot
  keep one (its Hermite caps the start speed's slope), and no caller
  passes one.
- Pinned: `flight-replan.test.ts`, "a replan's duration" (a type error,
  and the same duration with and without one).

## Chained replans inside a clamped flight's ramp

- The chained-replan property (`flight-replan.property.test.ts`) runs
  chains of two or three replans, the clamped ramps included, and measures
  each replan over its step and steps down to 2 us.
- The jumps were not the clamp's: the same moment read as rest (a
  backward difference from a replanned flight's own start), and the join's
  floor stopped its radial correction with the camera under both landings
  (88 % at the end of a clamped flight's ramp). Both are fixed and pinned.

## A replan inside the first replan's join

- A defect, not the blend: a replan at or just after an earlier replan's
  start read the camera at rest (up to 176 %), fixed with a forward
  difference there.
- The step sweep then found two more inside a join: a ramp tail continued
  inside a join (6.8 % over 2 us), and velocities matched as means over
  1 ms (2.2 % early in a ramp from rest). Both are fixed and pinned.

## What is left

- Nothing of this note. The camera's speed at a replan (`speedAt`) is still
  a plain difference over up to 1 ms; that sizes the join, not the
  velocity's continuity, so it is not a defect.
