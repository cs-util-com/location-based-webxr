# frame-target.ts

## Purpose

The frame target, checked from a run's exact threshold counts: in a warm run of
the scripted zoom on one phone, no frame over 50 ms and at most 5 over 33 ms;
"a handful" is set to 5 and also reported at 3 and 10, so a run shows how
close it is to the line. The thresholds were set for a 60 Hz display, where
both lines sit within rAF jitter of a period multiple: 33 ms sits 0.3 ms
under two periods (33.3 ms, one dropped frame), 50 ms sits on three, and
"over" is strictly greater. So the count catches one drop most of the time,
and two drops in a row only when jitter pushes the interval past the line
(the open question below, on intervals that land on whole periods). 5
allows a handful of single drops per run.
At other refresh rates (the frame run calibrates the period) the same
milliseconds span other numbers of periods.

## Public API

- `FRAME_TARGET` - `{ hardMs: 50, softMs: 33, softAllowed: 5 }`.
- `FRAME_TARGET_HANDFULS` - `[3, 5, 10]`.
- `FrameTarget` - the target's type.
- `checkFrameTarget(over, target = FRAME_TARGET, handfuls = FRAME_TARGET_HANDFULS)`
  returns `{ pass, overHard, overSoft, target, handfuls: { allowed, pass }[] }`.
  `over` is `FrameHistogramSnapshot.over`.
  - `RangeError` when `over` lacks `hardMs` or `softMs` (an uncounted
    threshold would read as zero frames over it: a silent PASS), or when
    `softAllowed` or a handful is not a non-negative integer.

## Invariants & assumptions

- `pass` is `overHard === 0 && overSoft <= softAllowed`; each handful is
  the same check with its own allowance. The handful equal to
  `softAllowed` always agrees with `pass`, and passing at a smaller
  handful implies passing at every larger one (property test).
- `overSoft` includes the frames over `hardMs` (the counts are cumulative);
  any of those fails the check anyway.
- "Warm" (a run after one reload, tiles from the HTTP cache) is the
  caller's condition; this module only checks numbers.
- What "over 33 ms" and "over 50 ms" mean at a refresh rate whose periods
  land on 33.3 and 50.0 ms is an open question (see `frame-histogram.ts.md`).

## Examples

```ts
checkFrameTarget(snapshot.over).pass; // PASS / FAIL on the page
```

## Tests

`frame-target.test.ts`: the declared target and handfuls; pass at the line,
fail one past it; the counts reported; the handful sweep; agreement and
monotonicity (property); refusal of uncounted thresholds and a malformed
target; another target with other handfuls.

## Import path

`gps-plus-slam-app-framework/utils/frame-target`, a built subpath of the published package
(a tsdown entry since 2026-10-28): the globe lab loads it by page path, and
the typed Globe package will import it through the package. The guard
`tests/repo-config/framework-deep-imports-are-built.test.js` keeps it an entry.
