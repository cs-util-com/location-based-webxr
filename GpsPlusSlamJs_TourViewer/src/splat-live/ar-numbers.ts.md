# ar-numbers.ts

## Purpose and API

`measurePart(samples, durationMs)` returns an `ArResult` for one load.
For example, `measurePart([{ms: 5000, pose: null}], 6000)` gives one picture
and one loss. No I/O or expected exceptions.

## Invariants

`ArSample` times are ordered milliseconds from the start. Steps are increments.
A missing pose field means no picture. Null and emulated positions count as
untracked. A contiguous run counts once, including at the first counted
picture. A jump requires adjacent valid `ArPosition` values over 0.3 m apart.
The device adapter rejects nonfinite coordinates. Samples before 5 seconds
are excluded from all counts and gaps. Rates use remaining seconds and are
zero without measured time. Gaps use nearest ranks and are null without a pair.

## Tests

`ar-numbers.test.ts` covers gaps, tracking, warmup and partial rates;
`ar-numbers.property.test.ts` that the numbers of any part agree with each other.
