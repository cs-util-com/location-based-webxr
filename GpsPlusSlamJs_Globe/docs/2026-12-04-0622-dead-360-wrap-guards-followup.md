# Dead `>= 360` guards after the bearing wrap - followup

Status: open. Filed 2026-12-04 from the review of the change that moved the
two wraps below onto the framework's `normalizeBearingDeg`. That change kept
the guards as they were so it stayed a pure substitution.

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
