# Zip scan and Free: follow-up

One gap is left by the rule that no free of complete browser copies starts while a zip scan runs. Cancel settles a scan at once, also when a session open or a zip read never answers, and Free reads each matched zip again before it deletes a browser copy, so a cancelled scan that keeps its earlier matches frees nothing on a zip replaced or deleted since. What is left is a pick refused during a scan, which is not announced, and it is worth a decision.

## A pick refused during a scan is not announced

- `renderSheet` in `src/ui/unfinished-sheet.ts` ends in `sheet.replaceChildren(...)`, so every `role="status"` node in the sheet is a new node on every render, up to five times a second while a scan reports progress.
- To keep a screen reader from repeating it on every step, the notice of a pick refused during a scan is rendered without the role. It is visible but never announced, and the scan's summary replaces it when the scan ends.
- The fix at the source: keep one live-region node across redraws and change only its text, so a notice keeps its role and is announced once. That touches how the whole sheet renders, not only this notice.
- Smaller cleanups, which need not wait for that fix: a `live` parameter on `notice()` instead of building the role and removing it; scope the view test's single-live-region assertion to this notice instead of the whole sheet.
