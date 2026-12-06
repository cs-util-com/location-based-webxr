# "Pairs neither done nor failed" is counted in two places

Status: open.

- **What:** the number of ready pairs without a result, `total - done - failed` over `measureProgress`, is computed in two places of the feature-match check:
  - `zipCounts` in `src/checks/feature-match/feature-match-slice.ts` (the run zip's `missing`, at its start, when it reads the state it packs, and when a pair is dropped while it is prepared);
  - `pend` in `endView` of `src/checks/feature-match/guided-scene-model.ts` (the end view's estimate and its "stopped" test).
- **Why it matters:** two copies of one count can drift; a change to what counts as pending (a failure kept for this load only, say) would have to find both.
- **Suggested change:** a `pending` field on `MeasureProgress` next to `waiting` (`waiting` leaves the running pair out, `pending` would not), read by both places; update the `MeasureProgress` literals in `guided-model.test.ts` and the two sidecars.
- **Why not done with the zip count fix:** it changes a type that several views and tests build by hand, which is a refactor of its own, not part of the count fix.
