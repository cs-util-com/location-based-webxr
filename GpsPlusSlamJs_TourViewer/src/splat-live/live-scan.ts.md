# live-scan.ts

## Purpose

Brings a scan of this phone to its splat: looks for the copy the recorder handed over, starts it
by itself where that is allowed or at a tap, and lets the copy go once its splat is in a file.

## Public API

- `createLiveScan(asked, deps) -> { use(action), lookAgain(), splatSaved(id), dispose() }`; `asked`
  is the scan the page's address asks for (`askedScan`), or null. It looks at once.
  - `use("make" | "reopen" | "remove" | "share")` - a tap on what the page offers. Does nothing
    while another one is still at work.
  - `lookAgain()` - somebody came back to the page. Nothing while the page works. On the start page
    it looks for a run too: one can have been left since, also where there was none.
  - `splatSaved(id)` - the splat made of this scan is whole in a file: its copy goes.
- Nothing rejects. What did not work is `trouble` in the store and a line in the log.

Example: `createLiveScan(askedScan(location.search), deps).use("make")`.

## Invariants & assumptions

- **One start by itself at most** (`automatic` of `scan-slice.ts`). It is used up before the
  recording is opened, and by everything that comes first: a chosen file, a run that is there.
- **The try is noted on the disk before the recording is opened,** and so before the graphics card
  is touched. A page that dies there finds the note and waits for a tap. Where the note cannot be
  written nothing starts by itself: every visit would start it again.
- **An unsaved splat is never replaced without a tap.** Once everything is loaded the page looks for
  a run a second time; one it had not shown before stops the scan (`may`).
- **The copy is deleted here in two cases:** `remove` at a tap, and `splatSaved`. The third, a newer
  complete scan, is the recorder's (`scan-handover` of the framework). A file the person picks in the
  dialog is not taken for the scan, so saving its splat deletes no copy.
- The copy's lock is held while its run is made, so that a newer scan does not delete it under the
  reader. It goes when no run came of it, and when another recording takes the run's place.
- The address asks for the scan until its run trains, or until the scan is removed or its splat saved:
  up to then a reload asks again, and from then on the run itself comes back.
  - It is asked for no more either once a file the person chose trains while the scan's copy is gone or
    damaged. A file with another name than the scan's is another recording: the scan stays asked for.
- Without a usable copy the way is the person's own file: through the handle that the recorder
  kept, which may ask for permission, else through the file dialog. An asked scan whose file is known
  is offered as its file even where an older copy lies here.
- A look is waited for 10 s, a note 5 s. A copy that is handed out later is let go at once.
- The log has the size, how long writing the copy took and how long finding it. How long
  reading took is the run's line "taken into memory".

## Tests

`live-scan.test.ts` (each case of a visit with the real page, run and storage in memory),
`live-scan.property.test.ts` (any order of scans, visits, taps, crashes and failing steps: nothing goes
that nobody let go, and nothing starts by itself twice), the recorder's `playwright-tests/splat-scan-path.spec.js`
(from the recorder to the saved splat in a browser).
