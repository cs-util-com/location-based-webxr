# Tour game rules properties: one counter still on the noisy generator - followup

Status: open. Filed 2026-12-05.

`src/ar/tour-game-rules.property.test.ts` checks after each `fc.assert`
that the property reached its interesting case (`expect(count)
.toBeGreaterThan(0)`). Such a counter fed by a generator that is not
coupled to the game it runs in can read 0 on an unlucky seed, and the test
then fails although the rules are right. The quiz property no longer has
that problem: its well-formed branch draws `visibleCounterGame` and
`validEffectsFor`, so valid costs land on a visible counter. One counter
and two readability points were left as they are.

## The `greyed` counter of the needs property

- `lists needs that are enough together and each one necessary` still draws
  the noisy `game`, `condition` and `effects` arbitraries, so its `greyed`
  count rests on luck.
- Measured over 1,000 seeds at `numRuns: 400`: never 0; minimum 3, mean
  11.58 greyed cases per 400 runs (2.9 % of runs). A 0 then has a
  probability of about 7.9e-6 per run of the test, roughly 1 in 126,000.
  The measuring script is not in the tree.
- The two counters of `hides an option only for a secret or a name or number
the game cannot read` (`hidden`, `hiddenInputs`) were measured the same
  way: minimum 310 and 308 per 400 runs, so they are not at risk.
- Suggested fix, if it ever reads 0: give this property the same coupled
  branch as the quiz property (a game with a visible counter, costs drawn
  onto it), keeping the noisy branch for the refusal paths.

## Readability of the valid-effect generator

- `ValidEffectSpec` is `[kind: number, index: number, neg: number]`: kinds 0
  and 1 set and clear a label, 2 is a gain, 3 and 4 are both costs (listed
  twice so costs are 2 in 5, since a cost is what greys a quiz), and `neg`
  is drawn negative and negated for a gain. Named kinds
  (`'set' | 'clear' | 'gain' | 'cost'`, `cost` listed twice) and a positive
  magnitude would carry this in the type; distribution and shrink order
  stay the same.
  - In a game with no labels, `set` and `clear` fall through to the counter
    branch, so such a game draws 4 in 5 costs. Harmless (it pushes towards
    `greyed`), but nothing says so.
  - `visible.length > 0` in `validEffectsFor` cannot be false at its one
    call site, since `visibleCounterGame` always has a visible counter:
    drop the guard or name it as the contract in the doc comment.
- `makeGame(minCounters, visibleFirstCounter)` is called only with
  `(0, false)` and `(1, true)`. One flag (for example `wellFormed`) says the
  same and admits no unused combination.
