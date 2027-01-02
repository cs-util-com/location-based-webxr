# walk-keep.ts

## Purpose

The visitor's walk, kept in the browser while its page is gone. A phone
reloads a page by itself when memory is short; the walk then goes on where it
was instead of from zero.

## Public API

- `wireWalkKeep({ store, storage, now })` - two listeners on the page's store
  (`listenToDocument`). Wired once by `main.ts`, before any tour opens, on a
  visitor's page only.
  - A tour opens (`tourDocument/opened`): its walk is read and dispatched as
    `walkOpened`, with `kept: null` where there is none. A tour without
    stations, and a close, clear the walk.
  - The walk changed (its progress, the chosen target or the shown story
    blocks): it is written at once, and `walkKeptSet` says whether the
    browser took it. With every station waiting again the entry is removed.
  - `storage` - `localStorage`'s two methods, or null where it is forbidden;
    `now` - wall time, since it is compared across page lives.
- `WALK_KEEP_KEY` - `tour-viewer.visitor.walks.v1`, one JSON object: per tour
  `{ atMs, stations: { <id>: "found" | "done" | "skipped" }, finished,
finishWaitId, chosenId, shownBlocks }`.
- `WALK_KEEP_MS` - 12 hours.

## Invariants & assumptions

- **Per tour and version of it.** The entry's name is a key of the whole
  `tour.json` as read (`text-key.ts`), which holds the tour's id and the ids
  of its saves. A changed tour starts fresh, also one changed by hand.
- **12 hours from the last step,** not from the last look: reading a walk
  back writes nothing (`resumed`). Entries past the limit are not read, and
  go at the next write. A day out with a long break stays inside 12 hours,
  the next morning's visit does not; 8 hours would cut a full day, 24 would
  bring yesterday's walk back.
- **Before the page reads the tour.** The document opens before the tour
  counts as settled, and the guide starts a walk only for a settled tour, so
  the walk read back is there first and the guide goes on with it.
- **No clock is kept.** The skip clocks, the undo of a skip and its note
  belong to the visit they were made in.
- **Nothing in the storage is trusted:** no JSON, another shape, a mark that
  is none of the three or a station the tour lacks is left out. A storage
  that throws on a read means no walk; on a write, `kept` is false and the
  page promises less (`walk-sheet-model.ts` `awayModel`).
- Each write reads the other tours' walks anew, so two tabs with two tours
  keep both. Two tabs with the same tour: the later step wins.
- Only station ids and marks are stored, never a position.

## Example

```ts
wireWalkKeep({
  store: arStore,
  storage: pageStorage(),
  now: () => Date.now(),
});
```

## Tests

`walk-keep.test.ts` (two stores over one storage: the page before and after a
reload; a storage that is missing, full or holds broken parts; the guide
playing a cut-short story again), and
`playwright-tests/visitor-walk.spec.js` "a reload in the middle of a walk".
