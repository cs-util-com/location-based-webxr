# Dead `>= 360` guards after the bearing wrap - followup

Status: open. Filed 2026-12-04.

Two wraps that now call the framework's `normalizeBearingDeg` keep a
`>= 360` guard that can never fire, and one of them carries a comment that
says it can.

## The guards

- `src/globe-stars.ts`, `greenwichSiderealAngleRad`:
  `wrapped >= 360 ? 0 : ...`.
- `src/globe-surface-material.ts`, `cloudLonOffsetRad`:
  `deg >= 360 ? 0 : ...`, with the comment "A tiny negative remainder can
  round up to exactly 360."

## Why they are dead

- `normalizeBearingDeg` returns a value in `[0, 360)`: its fast path returns
  `deg` only when `deg < 360`, and its slow path is
  `((x % 360) + 360) % 360`.
- `(x % 360) + 360` can round up to exactly 720, but the outer `% 360` turns
  that into 0, so exactly 360 never comes back. The guards were already
  dead before the change, and the comment is wrong.

## Suggested fix

- Drop both branches and the comment, and return `deg * DEG2RAD` directly.
- Behaviour is unchanged, so the existing tests of the two functions are the
  check; no test pins the dead branch.
