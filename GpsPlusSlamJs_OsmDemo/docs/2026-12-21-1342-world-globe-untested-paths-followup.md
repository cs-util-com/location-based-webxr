# Untested paths in world-globe.ts: follow-up

**Status:** filed, not acted on.

## What is there

- `world-globe.ts` needs WebGL, so no unit test runs it. Two of its paths have
  no test at all:
  - The world brightness is applied in three places per frame: the city
    pass (`demoExposure * gain`), the globe pass (`globeExposure * gain`) and
    the exposure put back in `finally`. Dropping the gain from any one of them
    fails no test; the city or the rest of the globe frame then loses the lift
    between 15 and 30 km.
  - The globe view's dispose must not free the demo's own renderer, so
    `renderer.dispose` is swapped for a no-op while `view.dispose()` runs and
    put back in `finally`. Deleting the put-back fails no test; the demo's
    renderer would then keep its WebGL context after teardown.

## What to do

- Move the per-pass exposure choice into a pure helper (distance and the two
  base exposures in, the three exposures out) and test it at 8, 15, 30 and
  60 km.
- Move the dispose hold-off into a small helper such as
  `withoutOwnDispose(renderer, fn)` and test it with `{ dispose: vi.fn() }`:
  the stand-in while `fn` runs, the real one afterwards, and the put-back when
  `fn` throws.
