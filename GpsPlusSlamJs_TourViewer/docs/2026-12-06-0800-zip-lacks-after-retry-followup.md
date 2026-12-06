# A zip saved with every pending pair failed never reports what a retry adds

Status: open.

- **What:** `zipLacks` in `src/checks/feature-match/guided-scene-model.ts` returns 0 when the saved zip has no `missingKeys`. That is also the case for a zip saved while every pair without a done result had failed: a failed pair has a result entry, so it is in neither key list.
- **How it shows:** "Retry failed" (`failedRetried`) drops the failures that were not stored, the queue measures those pairs again and their results land after the zip was packed. `p.done` rises while `doneKeys` stays, but the early return keeps `zipLacks` at 0, so the end view offers the plain "Download again" and says nothing about the results the saved zip lacks.
- **Suggested change:** once measuring ends, the exact test is `p.done > z.doneKeys.length` rather than `missingKeys.length <= 0`. The branch for pairs still measuring (`still`) needs its own decision, since there the count is forward-looking and the results done since are not in it. Pin it with an end-view test: zip saved with all pending pairs failed, retry, a result stored, the end view reports one result the zip lacks.
- **Why not done with the zip key fix:** the path existed before it (the old counts gave the same 0) and it changes what the end view offers, which wants its own test and review.
