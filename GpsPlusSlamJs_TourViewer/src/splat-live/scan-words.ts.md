# scan-words.ts

## Purpose

What the live page says and offers about a scan of this phone.

## Public API

- `scanCard(live, scan, now) -> ScanCard | null` - the start page's words and its two buttons; null
  where there is no scan to speak of.
- `besideScan(words, live, scan)` - the card's words with what the scan adds to them.
- `startsScan(live, scan)` - the main button starts the scan, or did so just now: the splat before it is
  saved.
- `insteadText(live, scan)` - the quiet way that lets an unsaved splat go; null where it is not offered.
- `unfinishedLine(live, scan)` - a scan waits in the recorder; "" for none.
- `whenOf(at, now)` - "today", "yesterday" or "12 March".

Example: `scanCard(live, scan, Date.now())?.main?.text === "Make the splat"`.

## Invariants & assumptions

- Pure. Nothing here judges the scan.
- A splat whose chosen file could not be written counts as unsaved: the scan is offered only by the
  way that lets the splat go.
- **A button that lets an unsaved splat go says so,** and names what goes: this splat, both, or the one
  of two that is in no file. Where one of an earlier visit is known but not in
  the picture, "Make the splat" and "Open ... again" end with "instead of the old one".
- Every offer to remove the copy names the file that stays.
- While something is on its way the card has no button.
- A browser that cannot make splats gets "Share the recording" as its main way.
- While another tab makes a splat nothing is offered: the storage holds one run.
- That a scan took the place of an unused one is said once, with the file that one is in.
- The scan the run was made from is not spoken of beside that run.

## Tests

`scan-words.test.ts`; on the page `live-scan.test.ts`.
