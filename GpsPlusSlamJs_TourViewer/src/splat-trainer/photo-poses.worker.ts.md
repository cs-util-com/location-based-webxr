# photo-poses.worker.ts

## Purpose

The pose worker of the splat trainer page: a shell that hands the worker's global
scope to the framework's `runPhotoPosesWorker`
(`gps-plus-slam-app-framework/ar/photo-poses-worker`). The calculation is in this
bundle only.

## Behaviour

- Does nothing until the page's message arrives, takes one stretch, and is ended by the
  page. `photo-poses-spawn.ts` starts it.

## Tests

None of its own: it holds no logic. `line-up.test.ts` uses a fake in its place, and
the library tests the calculation.
