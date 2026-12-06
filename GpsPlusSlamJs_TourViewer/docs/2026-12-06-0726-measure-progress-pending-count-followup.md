# "Pairs neither done nor failed" is counted in two places

Status: open.

- **What:** the number of ready pairs without a result, `total - done - failed` over `measureProgress`, is computed in two places of the feature-match check:
  - `left` in `src/checks/feature-match/guided-scene-model.ts` (`perPairMs`, one pair's share of the estimate);
  - `pend` in `endView` of the same file (the end view's estimate and its "stopped" test).
  - The run zip no longer counts it: it keeps the keys of the pairs without a result instead.
- **Why it matters:** two copies of one count can drift; a change to what counts as pending (a failure kept for this load only, say) would have to find both.
- **Suggested change:** a `pending` field on `MeasureProgress` next to `waiting` (`waiting` leaves the running pair out, `pending` would not), read by both places; update the `MeasureProgress` literals in `guided-model.test.ts` and the two sidecars.
- **Why not done with the zip fix:** it changes a type that several views and tests build by hand, which is a refactor of its own, not part of the zip fix.
