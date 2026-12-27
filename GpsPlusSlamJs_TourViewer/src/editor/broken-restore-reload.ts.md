# broken-restore-reload.ts

## Purpose

The reload of the editor page after a Restore that broke off
(`draft-offer.ts`): what it waits for, and whether the browser may still ask
before the page goes. Apart from `edit-main.ts` so that it can be tested
without a page.

## Public API

- `createBrokenRestoreReload(deps): () => Promise<void>` - the function one
  press of "Reload the page" runs. Its promise ends once `leave` was called.
  - `deps.saving()`, `deps.savesSettled()` - whether a save runs, and the
    wait until none does.
  - `deps.draft` - `idle`, `close` and `letGo` of the open draft
    (`editor-draft.ts`).
  - `deps.leave(unasked)` - loads the page again. `unasked` is false while a
    save still runs: the browser then asks, and the creator may stay.
  - `deps.waitMs` - the longest wait, for all of it together.

## Invariants & assumptions

- **The order:** the saves end, the draft's writes end (its move to the file
  a save wrote is one of them), the draft is closed, its lock is let go, the
  page is left. A page loaded while the lock is held would say that another
  tab has the tour open, and offer nothing.
- **While a save runs the draft is not closed:** the save moves it when it
  lands.
- **Each press is a wait of its own.** Whether the browser may ask is judged
  at the moment the page is left, and a wait that is over closes nothing any
  more: the creator may have stayed.
- **Not covered:** the draft's move to the file a save wrote can take longer
  than the save itself. When only that move still runs at the limit, the page
  is left without a question. The draft is then whole only in its old place,
  which the file just written in place does not open under.

## Examples

```ts
const reload = createBrokenRestoreReload({
  saving,
  savesSettled,
  draft,
  leave: (unasked) => {
    leavingOnPurpose = unasked;
    window.location.reload();
  },
  waitMs: 10_000,
});
```

## Tests

`broken-restore-reload.test.ts`: the order, a save that outlasts the limit,
a second press after the creator stayed (the save ended, or still running), a
lock never let go and a wait that fails.
