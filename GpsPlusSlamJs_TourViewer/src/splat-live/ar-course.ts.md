# ar-course.ts

## Purpose and API

`createCourse(deps, pace)` drives the five loads from the live store.
For example, `await course.run(requestAr(overlay))` follows a start action.
`RequestAr` reports readiness with a close function, frames and resets, and
settles when the session ends. Rejection goes into the log. `stop()` asks the
active session to close. `steps(delta)` receives batch increments.

## Invariants

The store owns the current part, its start on the monotonic clock, seconds
left and completed numbers. The course buffers only raw samples for that
part. The first frame at or past 90 seconds switches load and belongs to
the new warmup. On early exit the last part uses actual elapsed time.
The caller holds training before requesting AR. Exit restores full speed.

## Tests

`live-run.test.ts` drives a fake session through completion and early exit.
