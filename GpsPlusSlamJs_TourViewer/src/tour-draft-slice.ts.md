# tour-draft-slice.ts

## Purpose

The open tour's draft question in the page's store, one slice for both
pages that edit a tour: the phone page (`creator-draft.ts`) and the
desktop editor (`editor/draft-offer.ts`, started by `edit-main.ts`).
Both render the offer and "Delete it"'s progress from its selectors (the
phone also the note that an edit waits), so the question has one shape and one set of
rules, whichever page asks it.

## Public API

- `tourDraftReducer` - mounted as `tourDraft` by `createTourViewerStore`
  (`tour-viewer-session.ts`).
- `tourDraftActions`:
  - `readStarted()` - a new question: the open tour's draft is read.
    Moves `generation`.
  - `questionEnded()` - the question ends without a tour closing (the
    phone's teardown). Moves `generation`. `tourDocument/closed` does the
    same.
  - `found({ generation, text })` - the read found a draft to offer, in
    these words. Only while `reading`.
  - `noneFound({ generation })` - the read found nothing to offer, or
    could not read (no draft store, a read that threw). Only while
    `reading`.
  - `restored({ generation })` - Restore. From `offered` or `declined`,
    not while "Delete it" runs.
  - `declined({ generation })` - "Not now" (the phone) or "Just look" (the
    desktop): the offer is hidden, the
    draft still undecided. From `offered` only.
  - `reshown({ generation })` - a put-off offer shows again (the phone's
    AR start asks first; the desktop at each try to change something).
  - `deleteStarted({ generation })` / `deleteEnded({ generation, landed })`
    - "Delete it" runs; landed, the question ends in `none`; not landed,
      the offer stays with every answer on again and `failed`
      `"delete"`, until the next answer.
  - `restoreFailed({ generation })` - Restore broke off: the question is
    `broken` and `failed` is `"restore"`. The offer stays, but no answer
    moves it any more: only `readStarted`, `questionEnded` or a close. From
    `offered` only, not while "Delete it" runs. Only the desktop sends it.
  - `editsWaitingChanged({ count })` - the edit gate's count of waiting
    edits (`draft-edit-gate.ts` dispatches it). A first waiting edit
    shows a put-off offer again.
  - `keptCounted({ kept })` - what the draft keeps without offering it over this
    file, `{ kind, count }` each (`authoring-draft.ts` `leftOutCounts`): after
    the read, and once an item of it was changed here. How far a deletion of a
    kind is stays.
  - `keptDeleteStarted({ generation, kind })` / `keptDeleteEnded({ generation,
kind, landed })` - the deletion of one kind runs; landed, it goes from the
    list; not, it is `failed` and can be started again. Independent of the
    question's own answers.
- Selectors:
  - `selectKeptChanges(state)` - `KeptChanges[]`: `{ kind, count, deleting }`,
    `deleting` one of `no`, `runs` and `failed`.
  - `selectTourDraft(state)` - the slice.
  - `selectDraftUndecided(state)` - `offered` or `declined`: an edit then
    waits for the answer (the phone) or is refused (the desktop).
  - `selectDraftOffer(state)` - `{ text, waits, deleting, failed }`
    while the offer shows, else null. The phone appends its waiting line
    (`DRAFT_EDIT_WAITS`) when `waits`; on the desktop nothing waits.
  - `selectEditWaitsForRead(state)` - an edit waits for a draft still
    being read (the page says `DRAFT_BEING_READ`).
- `TourDraftState` - `{ status, generation, text, deleting,
failed, editsWaiting, kept }`; `TourDraftStatus` is `none`, `reading`, `offered`,
  `declined`, `restored` or `broken`.

## Invariants & assumptions

- **Generations:** every answer names its question. A read, a Restore or
  a "Delete it" that ends after the tour was read again or closed
  changes nothing (`tour-draft-slice.property.test.ts`). Only
  `readStarted`, `questionEnded` and `tourDocument/closed` move it, by
  one. `tourDocument/opened` does not: the desktop reads the draft
  before its session dispatches `opened`.
- `text` is set exactly while the draft is undecided or `broken`; `deleting`
  only while `offered`.
- **`broken` is an end, not a pause.** A part of the draft may stand in the
  tour then, so an answer given on top of it could lose the draft or write
  the half tour. The page is reloaded, and the next open offers the draft
  again.
- **A draft that cannot be kept is no state of the question.** No
  storage, another tab or a refused write is said by each page in its own
  words (the phone's placement note, the desktop's no-backup toast), and
  touches nothing here: a report of it while the draft is read must never
  turn away a draft the read then finds
  (`draft-shared-behaviour.test.ts`, "open with a refused meta write").
- **What stays outside the store:** the draft's records and photo bytes
  (each page's side table of the offer: `offered` in `creator-draft.ts`,
  the offer `editor-draft.ts` returns), and the gate's held actions and
  their promises (`draft-edit-gate.ts`): resources, not state. The gate
  reports only its count.
- Not recorded: no `tourDraft/*` action is among the page's persisted
  prefixes.
- **`editsWaiting` survives a new question**, unlike every other field
  (`nextQuestion`): it mirrors the gate's held edits, which only the gate
  changes (`editsWaitingChanged`). Reset by a read or a close, it would
  say nothing waits while edits still do, and `selectEditWaitsForRead`
  would hide the page's note.
- **"Declined" means no edit waits, by the callers' rule, not the
  reducer's:** the phone drops the gate's edits on "Not now"
  (`gate.drop()`) and on the desktop none waits, so `editsWaiting` is back to 0 whenever the status is
  `declined`. The reducer alone allows `declined` with `editsWaiting` > 0
  (a count dispatched after the answer), and the property test reaches
  that state only through its `stepOn` model of the pages.
- Defensive: a malformed generation or count changes nothing.
- **Not here yet:** this state of the question still lives in the pages,
  and moves with the one draft-writer core, a later step:
  - the phone (`creator-draft.ts`): the offer's `counts` and the other
    plain parts of `offered` (its deleted ids, codes, size, visits and
    settings record; the object records and photo bytes stay a side
    table), `caughtUp` (the open's draft took the page's earlier work),
    `warnedAboutPersistence` (the no-storage line was said), `undecided`
    (the open's codes holder), and the read's notes (`supersededNote`,
    `unreadNote`);
  - the desktop (`editor/editor-draft.ts`, `edit-main.ts`): the offer it
    keeps until it is restored or deleted (`offer`), whether the
    no-backup line was said (`told`), and the notes (`noBackupNote`,
    `unreadDraftNote`, the superseded lines of an open).

## Examples

```ts
store.dispatch(tourDraftActions.readStarted());
const question = selectTourDraft(store.getState()).generation;
// ... the read ...
store.dispatch(tourDraftActions.found({ generation: question, text }));
selectDraftOffer(store.getState()); // { text, waits: false, deleting: false, failed: null }
```

## Tests

- `tour-draft-slice.test.ts` - each answer's path, the reopen and close
  guards, "Delete it"'s progress and failure, a failed Restore that no answer
  moves on, malformed payloads, the note while a read runs, and
  `tourDocument/opened` keeping the question.
- `tour-draft-slice.property.test.ts` - random read, found, restore,
  decline, re-show, delete, reopen and close sequences with late
  answers: a late answer changes nothing, the invariants above hold, a
  decided question is never offered again, each status is reached only
  from where its answer may come (Restore from an undecided draft, a
  deleted one from a running "Delete it", an offer from a read or a
  put-off offer), and a waiting edit always shows a put-off offer.
- `draft-shared-behaviour.test.ts` - both pages keep the question here
  ("the draft question is the store's ...", "... after Delete it").
- `draft-edit-gate.test.ts` - the gate's count reaches the slice.
