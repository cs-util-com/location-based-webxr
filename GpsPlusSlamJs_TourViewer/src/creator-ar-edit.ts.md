# creator-ar-edit.ts

## Purpose

Editing the selected item or station in AR, as the creator's page (`creator-setup.ts`)
drives it. "Edit" on the item's card, or on the line that
names a station, loads the late code
(`ar-edit-loader.ts`), makes the sheet (`ar-edit/ar-sheet.ts`) and opens it.

## Public API

- `wireCreatorArEdit({ loader, host, fingers })` - `host` is the sheet's
  (`ArSheetHost`, `ar-gesture-host.ts`), `fingers` the finger layer's
  (`ArGestureLayerHost`). Returns a `CreatorArEdit`:
  - `open()` - "Edit" was tapped. The store says `opening` until the code is
    there, which the card, or the station's line, shows as "Opening…". On a failure it goes back to
    `closed` and `host.say` gets the reason: `SHEET_NOT_LOADED` without a
    connection (the next "Edit" tries again), `SHEET_BROKEN` when the code
    broke off on its way or the sheet could not be made. Does nothing
    without a selection or while the sheet opens or is open.
  - `ahead()` - an "Edit" may come: the code is loaded when idle.
    `creator-setup.ts` calls it when a creator's tour opened on a device
    with AR, at a visit's start and for each item tapped in AR. Outdoors
    "Edit" works without a connection only when the code came before, and a
    try that fell into a dead spot is made again with the next tap.
  - `follow()` - the page's store changed.
  - `close()` - closes the sheet. What is still being typed is written by
    the time it returns.
  - `frame(dtS)` - one frame of a creator's session. The first one with an
    item selected loads the fingers' layer (`ar-edit/ar-gesture-layer.ts`);
    from then on it drives it.
  - `heightAtRing(id, ringY, ringUp)` - the layer's word on how high the item's pose
    goes when it is moved to the ring; null while there is no layer.
  - `endVisit()` - closes the sheet and lets the fingers go. A gesture that
    is on is not written.
  - `holdsText()` - whether a typed text that was refused is kept in its
    field, the sheet open or closed.
- `SHEET_NOT_LOADED`, `SHEET_BROKEN` - what a failure says. The second asks
  for a reload of the page (`ar-edit-loader.ts` says why).

## Invariants & assumptions

- What is open is the store's (`creator-selection-slice.ts`); nothing of it
  is kept here.
- A sheet given up while its code loads (the item let go, a Finish) stays
  closed, and its failure is not said.
- The layer is asked for once per selection. That it did not load is not
  said: nobody pressed anything, and the card's own buttons still work.
- One sheet and one layer for the page's life, so it still has a refused text when it is
  opened again.
- **Whoever reads the tour for good closes the sheet first**: a Done, and a
  visit's end before its settle. `creator-setup.ts` does both.
- **A refused text is never lost unsaid.** The sheet's X keeps it and nothing
  on the card shows it, so whoever ends the visit asks `holdsText()`
  whatever the sheet's state: a Done holds the creator once and says where
  the text is (again after the sheet was opened, and in the next visit), the
  end of the visit says it on the page, and leaving the page asks first
  (`finish-guard.ts` `textWaits`).

## Examples

```ts
const arEdit = wireCreatorArEdit({ loader: createArEditLoader(), host });
store.subscribe(() => arEdit.follow());
arEdit.open(); // "Edit"
arEdit.close(); // Done
if (arEdit.holdsText()) say("A text you typed is not saved …");
```

## Tests

- `creator-ar-edit.test.ts`: opening, each failed load and a second try, a
  sheet given up, the close, a refused text told open and closed.
- `authoring-settle.test.ts` ("the sheet that edits an item in AR, and what
  ends it"): in the creator's setup, with a Done and a visit's end.
