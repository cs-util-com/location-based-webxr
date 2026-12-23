# draft-offer.ts

## Purpose

The desktop editor's draft question: what its three answers (Restore, Just
look, Delete it) do, apart from the dialog that shows them
(`draft-dialog.ts`). `edit-main.ts` wires it to the session; the logic lives
here so it can be tested without a page. Its status is the store's draft
question (`tour-draft-slice.ts`), shared with the phone page, and the view is
drawn from that slice.

**The question comes before any edit.** Until Restore or "Delete it" the
store's gate refuses every edit (`draft-edit-gate.ts`, mode "refuse"), so no
change can stand between the file's tour and the draft's.

## Public API

- `createDraftOffer(deps): DraftOfferAnswers` - dispatches the offer
  (`found`) into the question `deps.question` names and holds the store's
  draft gate; each try to change something shows the question again
  (`reshown`). It draws the view from the store on every change of the slice.
  An offer the slice refuses (its question moved on while the draft was read)
  holds nothing, shows nothing, and its answers do nothing: no answer of it
  could release the gate.
  - `deps.store` - the page's store: `dispatch`, `getState`, `subscribe`
    and its `draftGate` (`hold`, `release`).
  - `deps.question` - the slice's `generation` the page read when it
    started reading the draft (`readStarted`, in `edit-main.ts`).
  - `deps.text` - the offer's own words.
  - `deps.render(view | null)` - shows a `DraftOfferView`
    (`{ text, deleting, failed }`) or hides the question.
  - `deps.say(text)` - a line for the creator.
  - `deps.current()` - whether the offer's tour is still the one open.
  - `deps.restore()` - puts the draft back: `{ count, line }`.
  - `deps.discard()` - "Delete it"'s removal; resolves whether it landed.
  - `deps.discardFailed` - the view's `failed` when it did not.
  - `deps.restoreFailed` - the view's `failed` when `restore` threw.
  - `deps.takeBack()` - takes what a Restore that broke off left out of the
    tour again (`session.takeBackRestore`); null when nothing was left.
  - `deps.takenBack(back)` - the line saying so; `deps.takeBackFailed` - the
    line when `takeBack` threw.
  - `deps.changed(count)` - an answer changed the tour: a Restore put work
    back, or what one had left was taken back (the undo step and the
    unsaved mark).
- `DraftOfferAnswers`:
  - `restore()` - opens the gate, restores, dispatches `restored` (the
    question goes) and says the restore's line. When the restore throws, the
    gate closes again and the question stays (`restoreFailed`), saying so,
    with every answer still on.
  - `justLook()` - dispatches `declined` (the question goes); the gate keeps
    refusing, so the first try to change something asks again. The draft is
    kept, and offered by the next open too.
  - `deleteIt(): Promise<void>` - dispatches `deleteStarted` (every answer
    off), awaits the removal and dispatches `deleteEnded`. Landed: what a
    Restore that broke off left is taken back, then the gate opens and the
    question goes, and the creator is told if anything was taken back. Not landed: the question stays with its
    answers on again and says why, and nothing may be edited.

## Invariants & assumptions

- **Restore opens the gate first.** It puts a smaller file back with an edit
  the gate refuses (`assetOptimized`); with the gate still closed that file
  was lost and still counted as restored.
- **The question ends only after the restore returned.** Ended before, a
  throw left no dialog, no word and an open gate, and the next edit wrote
  over the undecided draft's settings record. A part that came back before
  the throw stands in the tour as unsaved work until the next answer: the
  next Restore brings the rest and makes nothing twice, "Delete it" takes
  it back.
- **What was deleted is not in the tour.** The taking back runs after the
  deletion landed (a failed one leaves the tour and the draft as they are)
  and before the gate opens, so no edit comes in between. When it throws,
  the draft is already gone, so the question ends and the gate opens all
  the same, and the creator is told that part of the work is still there.
- No answer runs while "Delete it" runs or while the question is hidden.
- An answer after the tour was left only hides the question: the gate was
  already ended by the document's `closed` / `opened`. A read of the next
  tour (a new `generation`) hides it too and unsubscribes it; its answers
  change nothing then.
- No status in this closure: the view is drawn from `selectDraftOffer`
  and redrawn only when what it shows changed.

## Examples

```ts
store.dispatch(tourDraftActions.readStarted());
const question = selectTourDraft(store.getState()).generation;
const answers = createDraftOffer({
  store,
  question,
  text: "2 earlier changes were not saved.",
  render: (view) => dialog.render(view, () => answers),
  say: toast,
  current: () => session.key === key,
  restore: () => session.restore(),
  discard: () => draft.discard(),
  discardFailed: "The earlier changes could not be deleted.",
  restoreFailed: "The earlier changes could not be restored.",
  takeBack: () => session.takeBackRestore(),
  takenBack: () => "The tour is back as it was opened.",
  takeBackFailed: "Part of the earlier changes is still in the tour.",
  changed: (count) => markChanged(count),
});
```

## Tests

- `draft-offer.test.ts` - each answer: what the gate does, what is said and
  how the slice's status moves; "Delete it"'s progress and failure; a Restore
  that throws, and the next one; "Delete it" after one that broke off (the
  order of taking back and opening the gate, and a taking back that
  throws); an answer
  after the tour was left; the next tour's read hiding it; an offer the store
  refuses holding no edit.
- `editor-session-delete-it.test.ts` - a real session, draft and question:
  "Delete it" after a Restore that broke off leaves the tour as it was
  opened, and a reopen offers nothing.
- `editor-session-swap.test.ts` - a real Restore of a smaller file (red when
  the gate opens after the restore), and one that broke off half way.
- `draft-shared-behaviour.test.ts` - the same rule against the phone's.
