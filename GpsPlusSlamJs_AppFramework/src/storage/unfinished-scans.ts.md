# unfinished-scans.ts

## Purpose

A scan for a splat can end before its zip exists: the page was closed, or the
phone ran out of memory. The recorder keeps such a recording and offers it at
its next start. The page that makes splats uses this module to say that there is
one, and points to the recorder.

## Public API

- `SPLAT_SCAN_SCENARIO`: the scenario the recorder files scans for a splat
  under. The recorder records with this constant.
- `hasUnfinishedScan(nav)`: true when the recorder's list names a scan of that
  scenario that is not marked `released` and that no live page holds. Never
  rejects. A missing folder, a missing list and one that cannot be read are all
  false: it is a hint, and the recorder itself tells the whole story.

## Invariants

- Read only. No folder or file is created, not even an empty one.
- The place and form of the list and the names of the locks belong to the
  recorder. Its `unfinished-scan-contract.test.ts` writes with the recorder's own
  code and reads with this one, so neither side can change alone.

## Tests

- `unfinished-scans.test.ts`: each kind of entry, a held one, broken lists, and
  that nothing is created.
