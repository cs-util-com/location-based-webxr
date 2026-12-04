# Zip scan and Free: follow-up

No free of complete browser copies starts while a zip scan runs; they are freed by themselves after a finished scan, and a cancelled scan frees nothing. Cancel settles a scan at once, also when a folder listing, a session open or a zip read never answers. The free reads each matched zip again before it deletes a browser copy, under a deadline of 20 s without progress for each card, so a zip replaced or deleted since the scan frees nothing. Gaps left:

## A pick refused during a scan is not announced

- `renderSheet` in `src/ui/unfinished-sheet.ts` ends in `sheet.replaceChildren(...)`, so every `role="status"` node in the sheet is a new node on every render, up to five times a second while a scan reports progress.
- To keep a screen reader from repeating it on every step, the notice of a pick refused during a scan is rendered without the role. It is visible but never announced, and the scan's summary replaces it when the scan ends.
- The fix at the source: keep one live-region node across redraws and change only its text, so a notice keeps its role and is announced once. That touches how the whole sheet renders, not only this notice.
- Smaller cleanups, which need not wait for that fix: a `live` parameter on `notice()` instead of building the role and removing it; scope the view test's single-live-region assertion to this notice instead of the whole sheet.

## The zip can be replaced between the read again and the delete

- The free reads the zip again, then releases the browser copy. A zip replaced by an older copy in between is not seen.
- That window is only the release's few seconds (a folder walk and a recursive delete), against the time between a scan's read and the free that the read again closes.
- Closing it would need a lock on the picked file for the length of the release, which the browser offers only for files in its own storage (`createSyncAccessHandle`), not for a file picked on the phone.

## Reads slow enough to refuse

- The deadline restarts at each step of the matcher: each session opened, every 25 browser files and each zip. A read still refuses when one step takes longer than 20 s: 25 browser files read at more than about 0.8 s each, one zip directory read slower than 20 s, or a folder listing (before the first file) slower than that.
- Such a card keeps its match and is read again after the next scan; whether such phones exist has not been measured.

## Timings not measured on a phone

- The per-file read time and the release time (folder walk and recursive delete) of a real recording on a phone are not measured. The tests sweep them on a fake clock (up to 900 ms per file, a release up to 30 s, 96 copies of 2000 files at 15 ms per file with a 3 s release); the speed on a phone is the open number.
- A copy whose read stalls costs 20 s on every free, after the others; a folder where every copy stalls costs 20 s per copy, so 96 such copies would hold the free for about half an hour; Stop ends it at once, also during a stalled read, and gives the buttons back. How often a stall happens on a phone (a cloud copy that never downloads, a storage provider that hangs) is not measured.

## Where a busy card meets the free

- Card buttons stay usable while a scan runs, but `complete` and `confirmLoss` cancel the scan first, and the pick buttons are disabled while a card is busy. So a card is busy when a free starts only in two windows:
  - a write or loss started during the `checkSpace` await between a finished scan and its free: the slice holds the free off and marks it deferred, and it runs once that card settles (the end of `complete` or `confirmLoss`, or leaving the guide), so the copies no longer wait for another scan;
  - the free also waits while a "Complete all" guide is open, and runs once it is left.
- A picker opened before a card turned busy can still resolve while it is. That is not a window for the free: the pick starts no scan and says why until no card is busy.
- The free after a scan can be stopped, and it ends at once: a release already started finishes, the read of the card in progress is cut short at whichever step it is (it frees nothing), and the cards it did not free wait for the next finished scan, as after a cancelled scan.

## A read Stop broke off keeps its place

- A card whose read Stop cut short gets no cut-off mark (a tap is no evidence of a stall), so the next free meets it in its old place. A user who tapped Stop because the free sat on a stalling copy waits out its 20 s once more before the other copies are reached.
- Possible improvement: remember the card Stop was tapped on and read it last next time, with no notice and no cut-off claim.

## A thrown release outside the free

- The free after a scan catches a release that throws per card: the card stays listed with its own warning that the browser copy may be partly removed while its zip is complete, and the free goes on. `releaseUnfinished` never rejects (every throw becomes a `storage-failed` refusal), so that catch guards a release dep that breaks this contract. Two other callers of `deps.release` do not catch, and both items below are reachable only through such a dep:
  - in `settleWritten` (after a verified write), a thrown release reaches the catch of `completeCard`, which says "Writing failed. The zip on your phone is unchanged", although the zip was written and verified and part of the browser copy may be gone;
  - in `confirmLoss`, a thrown release rejects the action, which is documented as never rejecting, and the card it threw on and the cards after it stay `deleting`, so every button stays off until a reload.
- Open item: catch the release per card in both, with a notice that says what may have happened.

## A storage failure after the mark

- The case that is reachable in production: `markReleased` succeeds, then the folder delete fails partway, and `releaseUnfinished` returns `storage-failed`.
- The free lists the card under "Zip complete, copy kept", saying the copy was kept and is tried again after the next scan. Both are false: part of the copy may be gone, and the next load's repair finishes the release (it deletes the folder), so the card is gone after a reload.
- Open item: tell a refusal after the mark apart from one before it, and give that card a notice that says the copy is being deleted and its zip is complete.
