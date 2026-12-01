# Two-tier inline sensitivity in tour-markdown linearity tests: follow-up

## Where it stands

In `src/ar/tour-markdown.linearity.test.ts`, the random-chunk linearity checks are split into two tests (their measured hit rates, alignment bounds, and periodic-rescan floors live in the test's why-comment):

- Full alphabet (`TOUR_MARKDOWN_CHUNK_ALPHABET`): `50` runs at `8 000` against `128 000` characters. Reaches the strict delayed-onset sensitivity floor, but `50` runs have only about `10 %` odds of hitting a `2 in 1000` inline-only defect shape.
- Inline alphabet (`INLINE_ALPHABET`): `700` runs at `512` against `8 192` characters (~`0.5 s` median on desktop). Reaches high rare-shape coverage, at a higher quadratic-to-linear `q/c` floor.

So an unlisted inline-only defect shape whose quadratic term has delayed onset at or past the inline property's measured pass floor (`k >= 98` on `*a b_ `, with `81` to `97` unswept) can slip past both properties.

## Options to evaluate

- Add a second inline-alphabet tier at `8 000` against `128 000` characters (for example `100` runs, which costs about `1.05 s` median on desktop and gives `43.5 %` odds on a `5.7 in 1000` shape at the full-alphabet sensitivity floor).
- Or pick a larger single size pair for the 700-run inline property if the unit-test runtime budget allows (for example `2 000` against `32 000` costs about `2.16 s` median on desktop, ~`1.7 s` slower than `512` against `8 192`, and fails for every `k <= 313` on `*a b_ `).
- Or choose a size pair whose difference is divisible by `lcm(1..12) = 27 720` if strict chunk-boundary alignment across lengths `7, 9, 11` is also wanted (removing the ~1 % margin on crafted length-9 chunks). At a `16x` ratio the difference is `15 * small`, so `small` must be a multiple of `27 720 / 15 = 1 848`: the cheapest such pair is `1 848` against `29 568`, which lands near the `2 000` against `32 000` option in both runtime and sensitivity.

## Why it is separate

Keeping `512` against `8 192` keeps the inline property near `0.5 s` on desktop while catching every sampled chunk of the measured removed-bottom emphasis regression (see the test's why-comment). Whether to spend another `1 s` to `2 s` per unit-test run for delayed-onset inline sensitivity is a test-budget choice best decided alongside overall `GpsPlusSlamJs_AppFramework` unit-test timing targets.

## Related

- [tour-markdown.ts.md](../src/ar/tour-markdown.ts.md): parser invariants and linearity test overview.
