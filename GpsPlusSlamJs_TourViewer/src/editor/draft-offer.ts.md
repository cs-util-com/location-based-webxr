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
    (`{ text, deleting, failed, reloadOnly }`) or hides the question.
  - `deps.say(text)` - a line for the creator.
  - `deps.current()` - whether the offer's tour is still the one open.
  - `deps.restore()` - puts the draft back: `{ count, line }`.
  - `deps.discard()` - "Delete it"'s removal; resolves whether it landed.
  - `deps.discardFailed` - the view's `failed` when it did not.
  - `deps.restoreFailed` - the view's `failed` when `restore` threw.
  - `deps.reload()` - loads the page again; ends once the page was asked to
    go (`broken-restore-reload.ts`).
  - `deps.changed(count)` - a Restore put work back (the undo step and the
    unsaved mark).
- `DraftOfferAnswers`:
  - `restore()` - opens the gate, restores, dispatches `restored` (the
    question goes) and says the restore's line. When the restore throws, the
    gate closes again and `restoreFailed` ends the question: the view says so
    (`reloadOnly`) and only `reload()` still works.
  - `justLook()` - dispatches `declined` (the question goes); the gate keeps
    refusing, so the first try to change something asks again. The draft is
    kept, and offered by the next open too.
  - `deleteIt(): Promise<void>` - dispatches `deleteStarted` (every answer
    off), awaits the removal and dispatches `deleteEnded`. Landed: the gate
    opens and the question goes. Not landed: the question stays with its
    answers on again and says why, and nothing may be edited.
  - `reload(): Promise<void>` - after a Restore that broke off (`broken`),
    else nothing. When it ends the page may still be there: with a save
    running the browser asks, and the creator may stay.

## Invariants & assumptions

- **Restore opens the gate first.** It puts a smaller file back with an edit
  the gate refuses (`assetOptimized`); with the gate still closed that file
  was lost and still counted as restored.
- **The question ends only after the restore returned.** Ended before, a
  throw left no dialog, no word and an open gate, and the next edit wrote
  over the undecided draft's settings record.
- **After a Restore that threw only the reload goes on.** A part of the
  earlier work may stand in the tour. No input is known that makes Restore
  throw, so the state gets the smallest safe handling, not a way back: the
  gate stays closed, every answer is off (`reloadOnly`), the session writes
  neither the tour nor the draft (`editor-session.ts`), and the draft on the
  device is as it was, so the next open offers all of it.
- **The reload is offered also when a listener of the store throws** at the
  news that Restore broke off: the throw is logged and the view drawn
  directly. Without it the dialog kept three dead answers.
- **Known limit, a second tab.** The page holds the draft's lock until it is
  reloaded. A tab that opens the same tour between the reload and the open
  after it takes the lock, is asked the question and may answer it (also
  with "Delete it"); this page is then told that another tab has the tour
  open, and offers nothing. A second tab may also save the file itself at
  any time. Neither is particular to a broken Restore.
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
  reload: reloadAfterBrokenRestore,
  changed: (count) => markChanged(count),
});
```

## Tests

- `draft-offer.test.ts` - each answer: what the gate does, what is said and
  how the slice's status moves; "Delete it"'s progress and failure; a Restore
  that throws, after which only the reload runs, also with a listener of the
  store that keeps throwing; an answer
  after the tour was left; the next tour's read hiding it; an offer the store
  refuses holding no edit.
- `editor-session-swap.test.ts` - a real Restore of a smaller file (red when
  the gate opens after the restore).
- `editor-session-broken-restore.test.ts` - a real Restore broken off at each
  of its document changes and at the shelf: the draft untouched, every write
  of the tour refused, a save that was running harmless, both answers after a
  reload.
- `draft-shared-behaviour.test.ts` - the same rule against the phone's.
