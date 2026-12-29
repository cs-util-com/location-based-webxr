# kept-changes-view.ts

## Purpose

The lines about what the saved draft keeps without offering it over the opened
file (`authoring-draft.ts` `LeftOut`), each with a button that deletes the
changes of that line and nothing else. One view for the creator's page (step 5,
above the draft's offer) and the desktop editor (one toast that stays).

## Public API

- `showKeptChanges({ store, container, buttonClass, remove }) -> stop` - draws
  the store's `tourDraft.kept` into `container` and keeps it current, until
  `stop()`. The container is hidden while nothing is kept.
  - `remove(kind)` deletes them and resolves whether that landed; a rejection
    counts as not landed.
- `KEPT_NOT_DELETED` - said behind the line then.
- `DeletableKind` - every kind but `stations`.

## Invariants & assumptions

- The button is off and says "Deleting..." until `remove` ended. Landed, the
  line goes; not, it stays with `KEPT_NOT_DELETED` and the button is on again.
- One button for each line, never one for all: a line is what the creator reads
  before the tap.
- **A changed station has no button.** Its change is a part of the one record of
  the tour's settings. "Delete it" over the file that has the station names it
  and takes it away.
- The state is the store's (`tour-draft-slice.ts`): how far a deletion is
  outlives a new count, and an answer that ends after another tour was opened
  changes nothing.

## Example

```ts
showKeptChanges({
  store,
  container,
  buttonClass: "btn btn--prose",
  remove: (kind) => draft.deleteKept(kind),
});
```

## Tests

`kept-changes-view.test.ts` (the lines, a deletion that lands, one that does not,
another tour opened meanwhile); what a deletion leaves on the disk:
`draft-older-file.test.ts`, "deleted".
