# tour-events.ts

## Purpose

The open tour's presentation calls: what the page shows when a tour
opens, settles, reads its levels or closes. `wireTourEvents` builds the
`ArchiveOpenCalls` that `wireArchiveOpen` takes at construction; the open
path makes each call at its own position, so the order of what the page
is told lives in `archive-open.ts` and is pinned end to end by
`tour-events.wiring.test.ts`. Built by `main.ts` once every module these
calls reach is wired (the open path is wired last), which is why they are
not late-bound hooks.

## Public API

- `wireTourEvents(deps: TourEventsDeps): ArchiveOpenCalls`
- `interface TourEventsDeps` - the modules the calls reach, each typed as
  a `Pick<>` of the real one (a renamed method fails to compile, in the
  page and in the wiring test alike): `print`, `wizard`, `setup`,
  `viewer`, `renderArStatus`, `renderArEntry`, `stopStations`,
  `releaseTourMedia`, `confirm(question)` (`window.confirm` on the page)
  and `page`, the mode's own views.
- `interface VisitorTourViews` - `{ mode: "visitor", visitorStart,
visitor, renderContact, renderKeptWalk }`: the start page, the visitor
  screen's line, the contact under the error box and the progress of a walk
  the phone kept.
- `interface CreatorTourViews` - `{ mode: "creator", tourNameField,
visitorLinkNote, tourKey }`: step 3's tour name, the note on what a
  visitor of the hosted file reads while the tour is not finished, and
  the open tour's key for a typed name.

## Invariants and defensive measures

- No state lives here: what views read about the open tour is in the
  store (`tourDocument`, `viewerSession`) and the session; these
  functions only forward.
- A step-4 open keeps the creator in step 4 (`prefer: "measure"`); a
  file-opened tour has no link, so the print step keeps asking for one.
- `presentTourInfo(null)` clears: a visitor's start page clears, a
  creator's tour name and visitor-link note empty. A creator's tour name
  carries the tour's key only with a manifest.
- `presentTourLevels` reaches the visitor screen's line only; a creator's
  page has no line that follows the levels.
- `confirmLeaveTour` asks only when the setup says leaving needs it
  (`leaveNeedsConfirm`): a rebuilt tour file that was not saved.

## Examples

```ts
const archive = wireArchiveOpen({
  ctx,
  dom,
  cacheStore,
  corsProxyBaseUrl,
  mode,
  calls: wireTourEvents({
    print,
    wizard,
    setup,
    viewer,
    renderArStatus: arEntry.renderArStatus,
    renderArEntry: arEntry.renderArEntry,
    stopStations: () => {
      hooks.stopStations();
    },
    releaseTourMedia: () => {
      narration.reset();
    },
    confirm: (question) => window.confirm(question),
    page: {
      mode: "visitor",
      visitorStart,
      visitor,
      renderContact,
      renderKeptWalk,
    },
  }),
});
```

## Tests

`tour-events.wiring.test.ts` drives the real `wireArchiveOpen` over these
calls with recording fakes for every view and logs the store's open and
level actions in the same list: a creator's and a visitor's open, settle,
levels and close in order (the manifest pending at the first placement
trigger, the document open before the settle's views, the levels in the
store before their readers, the scan gate before the status line, the
document closed before the start page clears, the story stopped before
its media go), a broken manifest and unreadable levels, a declined leave,
a superseded open, a close step that throws (every later step runs, both
the open's and the integrity check's reports name it), a closed tour's
manifest landing after the next open settling nothing for it, and the
open still "opening" while it closes the tour before it.
