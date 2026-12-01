# Two-tier inline sensitivity in tour-markdown linearity tests: follow-up

## Where it stands

In `src/ar/tour-markdown.linearity.test.ts`, the random-chunk linearity checks are split into two tests:

- Full alphabet (`TOUR_MARKDOWN_CHUNK_ALPHABET`): `50` runs at `8 000` against `128 000` characters. Catches mild delayed-onset quadratics (down to a full-stack rescan on every `k`-th closer for `k <= 1 254` on `*a b_ `), but `50` runs have only about `10 %` odds of hitting a `2 in 1000` inline-only defect shape.
- Inline alphabet (`INLINE_ALPHABET`): `700` runs at `512` against `8 192` characters (~`0.5 s` median on desktop). Reaches `98.2 %` odds on a `5.7 in 1000` defect shape, but needs a `15.6x` (`8 000 / 512`) larger quadratic-to-linear ratio `q/c` to clear `MAX_SLOPE_RATIO` (`1.5`), so a periodic rescan with onset `k >= 98` passes there.

So an unlisted inline-only defect shape whose quadratic term has delayed onset (`k > 80`) can slip past both properties.

## Options to evaluate

- Add a second inline-alphabet tier at `8 000` against `128 000` characters (for example `100` runs, which costs about `1.05 s` median on desktop and gives `43.5 %` odds on a `5.7 in 1000` shape at the `k <= 1 254` sensitivity floor).
- Or pick a larger single size pair for the 700-run inline property if the unit-test runtime budget allows (for example `2 000` against `32 000` costs about `2.16 s` median on desktop, ~`1.7 s` slower than `512` against `8 192`, and fails for `k <= 313`).
- Or choose a size pair whose difference is divisible by `lcm(1..12) = 27 720` if strict chunk-boundary alignment across lengths `7, 9, 11` is also wanted (removing the ~1 % margin on crafted length-9 chunks).

## Why it is separate

Keeping `512` against `8 192` keeps the inline property near `0.5 s` and the full file under `2 s` on desktop while catching every immediate-onset inline quadratic shape. Whether to spend another `1 s` to `2 s` per unit-test run for delayed-onset inline sensitivity is a test-budget choice best decided alongside overall `GpsPlusSlamJs_AppFramework` unit-test timing targets.

## Related

- [tour-markdown.ts.md](../src/ar/tour-markdown.ts.md): parser invariants and linearity test overview.
