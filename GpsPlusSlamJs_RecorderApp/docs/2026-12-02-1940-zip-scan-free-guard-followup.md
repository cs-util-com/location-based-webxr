# Zip scan and Free: follow-up

Gaps left by the rule that no free of complete browser copies starts while a zip scan runs. The first two are older than that rule; the third came with it, since a pick refused during a scan used to settle the scan and show its notice as a live region. All three are worth a decision.

## Cancel does not end a scan that waits on a session open

- `indexSessions` in `src/recording/match-picked-zips.ts` checks the abort signal only between candidates; `indexOne` awaits `candidate.openSession()` and the first-action read without racing the signal.
- `runMatch` in `src/recording/unfinished-sheet-actions.ts` dispatches `matchScanFinished` only after `matchPickedZips` returns.
- So an OPFS open that never settles keeps the scan running after Cancel. Free then stays disabled as "Checking zips…" until a reload, and the progress bar stays too.
- Before the rule, Free stayed usable in that case; the stalled scan itself is an older hole.
- Options to weigh:
  - race each pending open against the abort signal, so Cancel settles the scan at once and a late open result is dropped;
  - a deadline per open, like `LOAD_TIMEOUT_MS` and `RECALL_TIMEOUT_MS` elsewhere in the app.

## A cancelled scan keeps the earlier matches

- A running scan only upgrades a card's match; only a finished scan settles each compared card to that scan's result (`stampUnmatchedCards`). A cancelled scan settles nothing.
- So a card whose `complete` rests on a zip since replaced by an older copy keeps it after Cancel, and Free releases on that stored `matched-zip` proof. The release does not read the zip again.
- The same holds when no scan runs at all after the zip was replaced; the README states that a cancelled scan leaves the earlier matches in force.
- Options to weigh:
  - after a cancelled scan, refuse Free on matches the cancelled scan did not confirm, until a finished scan confirms them;
  - make the `matched-zip` release read the matched zip again before it deletes the browser copy, which also covers the case with no scan.

## A pick refused during a scan is not announced

- `renderSheet` in `src/ui/unfinished-sheet.ts` ends in `sheet.replaceChildren(...)`, so every `role="status"` node in the sheet is a new node on every render, up to five times a second while a scan reports progress.
- To keep a screen reader from repeating it on every step, the notice of a pick refused during a scan is rendered without the role. It is visible but never announced, and the scan's summary replaces it when the scan ends.
- The fix at the source: keep one live-region node across redraws and change only its text, so a notice keeps its role and is announced once. That touches how the whole sheet renders, not only this notice.
- Smaller cleanups, which need not wait for that fix: a `live` parameter on `notice()` instead of building the role and removing it; scope the view test's single-live-region assertion to this notice instead of the whole sheet.
