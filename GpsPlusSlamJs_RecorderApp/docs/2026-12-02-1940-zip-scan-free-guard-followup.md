# Zip scan and Free: follow-up

Two gaps left by the rule that no free of complete browser copies starts while a zip scan runs. Neither is new with that rule; both are worth a decision.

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
