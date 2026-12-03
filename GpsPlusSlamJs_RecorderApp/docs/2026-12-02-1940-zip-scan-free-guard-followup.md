# Zip scan and Free: follow-up

No free of complete browser copies starts while a zip scan runs. Cancel settles a scan at once, also when a folder listing, a session open or a zip read never answers. Free reads each matched zip again before it deletes a browser copy, under a deadline of 20 s without progress, so a cancelled scan that keeps its earlier matches frees nothing on a zip replaced or deleted since. Two gaps are left.

## A pick refused during a scan is not announced

- `renderSheet` in `src/ui/unfinished-sheet.ts` ends in `sheet.replaceChildren(...)`, so every `role="status"` node in the sheet is a new node on every render, up to five times a second while a scan reports progress.
- To keep a screen reader from repeating it on every step, the notice of a pick refused during a scan is rendered without the role. It is visible but never announced, and the scan's summary replaces it when the scan ends.
- The fix at the source: keep one live-region node across redraws and change only its text, so a notice keeps its role and is announced once. That touches how the whole sheet renders, not only this notice.
- Smaller cleanups, which need not wait for that fix: a `live` parameter on `notice()` instead of building the role and removing it; scope the view test's single-live-region assertion to this notice instead of the whole sheet.

## The zip can be replaced between the read again and the delete

- Free reads the zip again, then releases the browser copy. A zip replaced by an older copy in between is not seen.
- That window is only the release's few seconds (a folder walk and a recursive delete), against the hours or days between a scan and a Free that the read again closes.
- Closing it would need a lock on the picked file for the length of the release, which the browser offers only for files in its own storage (`createSyncAccessHandle`), not for a file picked on the phone.

## Reads slow enough to refuse

- The deadline restarts at each step of the matcher: each session opened, every 25 browser files and each zip. A read still refuses when one step takes longer than 20 s: 25 browser files read at more than about 0.8 s each, one zip directory read slower than 20 s, or a folder listing (before the first file) slower than that.
- Such a card keeps its match, so Free can be tried again; whether such phones exist has not been measured.
