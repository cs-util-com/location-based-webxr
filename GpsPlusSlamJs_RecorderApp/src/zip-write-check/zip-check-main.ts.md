# `zip-check-main.ts`

## Purpose

Entry of `zip-write-check.html`: gives the session the save dialog, IndexedDB (database `gps-plus-slam-zip-write-check`) and the clock, and the page the clipboard.

## Invariants

- One page at a time, held by the Web Lock `zip-write-check`: a second page would take a write that still runs in the first for a cut one. It waits, and its text says to close the other tab.
- The browser's exact version and the phone's model go only into the copied text. Nothing is sent.

## Tests

None directly: it only wires modules that have their own.
