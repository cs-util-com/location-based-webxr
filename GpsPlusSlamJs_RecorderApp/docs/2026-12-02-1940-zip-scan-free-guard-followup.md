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
- A copy whose read stalls costs 20 s on every free, after the others; a folder where every copy stalls costs 20 s per copy, so 96 such copies hold the sheet for about half an hour with every button off. How often a stall happens on a phone (a cloud copy that never downloads, a storage provider that hangs) is not measured.

## A free refused by a busy card is not tried again

- The free starts only at the end of a finished scan, and it does nothing while another attempt runs. Card buttons stay usable while a scan runs, so a "Complete zip" started then can still be writing when the scan finishes. The complete copies then stay unfreed until the next finished scan.
- The sheet says so once the write ends ("N complete copies are freed after the next finished scan"), so nothing is held without a reason. A free started again once the busy attempt settles would close the gap without another scan.
