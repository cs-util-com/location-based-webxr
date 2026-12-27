# draft-edit-gate.ts

## Purpose

The edit gate of a page's draft question. While a draft of the open tour
is undecided (offered, or put off), no edit of the tour document lands on
top of the draft. What becomes of an edit made then is the page's mode:

- **"refuse", the desktop** (`editor/draft-offer.ts`): the edit is refused
  and the question shown. Nothing waits there. The page asks `mayEdit()`
  before a character is taken, an item dragged, a file read or a job started
  (`editor/edit-lock.ts`); the refusal in the store is the second line.
- **"wait", the phone** (`creator-draft.ts`, `present`): a placement can be
  made in AR while the draft is still being read, so it waits for the answer.
  The page asks at the first edit that waits. A landed "Delete it" lets the
  waiting edits through; Restore drops them first (each was built from the
  document before the draft came back, and replayed after it would write its
  old values over the draft's) and says to make the change again; "Not now"
  drops them and says the change was not applied.

**Why:** an edit that landed on an undecided draft was the root of a
family of "live work wins" rules (poses carried along, records merged
station by station, ids spared by "Delete it"), and a declined rename,
reorder, deletion or character was still lost after "Not now" plus an
edit. With no edit ever landing on an undecided draft, the draft is
either restored whole or deleted whole, and every write after the answer
is the page's own.

## Public API

- `createDraftEditGate(): DraftEditGate` - one per store
  (`tour-viewer-session.ts`, `draftGate`), its middleware installed before
  the document's listener.
- `DraftEditGate`:
  - `middleware` - the Redux middleware. A held edit's dispatch returns a
    `HeldEdit` instead of the action, and reaches neither the reducer nor
    any listener.
  - `hold(ask, mode = "wait")` - from now on edits wait, or with `"refuse"`
    each is refused (its dispatch returns undefined) and `ask` runs each
    time. When they wait, `ask` runs inside the first
    waiting edit's dispatch (again after each `drop`), after the count
    of waiting edits reached the store; it shows the question and must
    not dispatch an edit of the document.
  - `mayEdit(): boolean` - whether a change may start now. False only while
    edits are refused, after `ask` has shown the question.
  - `release(): number` - the answer was given: holding stops and the
    waiting edits are dispatched in their order. Returns how many. Each
    is taken off as it is dispatched; the count in the store is 0 from the
    start.
  - `drop(): number` - the waiting edits are dropped (none applied, each
    `landed` settles `null`); still holding, so the next edit asks
    again. Returns how many, so the page can say a change was lost.
  - `holding()`, `waiting()` - whether the draft is undecided, and whether
    an edit waits now.
- `HeldEdit { kind: "held", landed }` and `isHeldEdit(value)` - `landed`
  resolves with `{ before }` (the root state just before the edit's own
  dispatch) once it is let through, or `null` once dropped.
- `DRAFT_GATE_PASSES` and `waitsForTheDraft(action)` - the classification
  (below).
- `refusedByDraft(store): string | null` - for a change that must not wait
  (the AR page's inspector edits, `ar-edit/ar-edit-commands.ts`): why it is
  refused now, or null while nothing is held. `DRAFT_DECIDE_BEFORE_EDIT`
  while the draft is undecided, else that it is being read or deleted and
  to try again in a moment.
- The words of the question (the waiting edits' are the phone's):
  - `DRAFT_EDIT_WAITS`, `DRAFT_EDIT_WAITS_IN_AR` - the question's words
    when an edit waits, said after the offer's own (in AR the placement
    note).
  - `DRAFT_EDIT_NOT_APPLIED` - after "Not now" dropped a waiting edit.
  - `DRAFT_EDIT_MAKE_AGAIN` - after Restore dropped one, appended to the
    restore's own line; `draftEditsMakeAgain(dropped)` picks it, or its
    plural for more than one. `DRAFT_EDIT_WAITS_IN_AR` says that Restore
    drops what was made in AR, and Delete it applies it.
  - `DRAFT_ANSWER_FIRST` - on the desktop, why an edit is refused while the
    question is open (`editor/editor-session.ts`).
  - `DRAFT_DELETING` - "Delete it"'s label while it runs, on both pages.
  - `DRAFT_BEING_READ` - an edit waits while the draft is still being
    read (the phone's note).

## Invariants & assumptions

- **What is held back is a denylist:** every action of the tour document's
  slice waits or is refused, except the types named in `DRAFT_GATE_PASSES`, each with its
  reason: `opened` / `closed`, `restored` (the answer's own change),
  `undone` / `redone` (nothing of this open is in the history while the
  draft is undecided; after a desktop Restore that broke off something is,
  and `HELD_SESSION` refuses both until the page is reloaded), the save's actions (a save writes the document,
  never the draft, so Save and Ctrl+S always run), `newStationArmed`,
  `assetsAdded`, and the codes' actions (their record re-states the
  waiting draft's). A new action of the slice therefore waits unless
  someone names it as passing; a test walks every action creator and
  fails on one that is neither.
- **Not now cancels:** a waiting edit is never applied later. The page
  says so (`DRAFT_EDIT_NOT_APPLIED`, `DRAFT_EDIT_MAKE_AGAIN`).
- **`opened` / `closed` end the question:** holding stops and what waited
  is dropped, so nothing of one tour lands on the next.
- **Order:** `release` replays in the order the edits were made, each
  through the store's full dispatch (so the document's listener writes
  its draft records for it); `creator-document.ts` maps each replayed
  action back to the change that made it (`held`, `backedUp`).
- **An edit writes a whole item**, so one worked out from the document
  without the edits that wait before it would write their old values back
  when it lands. AR refuses such an edit instead (`refusedByDraft`); on the
  desktop none waits.
- With "wait", `ask` is called once per wait, not per edit: a second edit
  while one waits joins it silently. With "refuse" each try asks.
- A gate opened before Restore puts the draft back lets the restore's own
  edits through (a smaller file is one, `assetOptimized`).
  `editor/draft-offer.ts` releases first for that reason.
- **The count is in the store, the edits are not:** the question's
  status (none, reading, offered, declined, restored, broken) and whether
  "Delete it" runs are the store's
  `tourDraft` slice (`tour-draft-slice.ts`), shared by both pages. The
  gate reports how many edits wait there
  (`tourDraftActions.editsWaitingChanged`) before it asks, and again at
  every drop, release and end of the question. The held actions and the
  promises their dispatches returned stay in the gate: resources, not
  state. The pages still call `hold` / `release` / `drop` themselves at
  each answer; running them from a listener of the slice is left to the
  one draft-writer core, a later step.

## Examples

```ts
const gate = store.draftGate;
gate.hold(() => showOffer(DRAFT_EDIT_WAITS));
const out = store.dispatch(
  tourDocumentActions.detailsChanged({
    details: { title: "X" },
    what: "a rename",
  }),
);
isHeldEdit(out); // true: not in the document yet
// Restore: the waiting rename was built before the draft came back.
const dropped = gate.drop(); // 1
store.dispatch(tourDocumentActions.restored(work));
gate.release(); // 0; the page says DRAFT_EDIT_MAKE_AGAIN
// or a landed "Delete it":
gate.release(); // 1: the rename lands on the file's tour
// or "Not now":
gate.drop(); // nothing applied; DRAFT_EDIT_NOT_APPLIED; the next edit asks again
```

## Tests

- `draft-edit-gate.test.ts` - pass-through while not holding, one ask per
  wait, restore/undo/non-edits passing, release in order, drop keeping
  the hold and returning its count, open/close dropping, the
  classification of every action creator (held or named as passing), a
  file use deleted / file replaced / asset optimized held, undo and redo
  changing nothing while undecided, and a property over random edits and
  put-offs (nothing lands before the answer, the last batch lands in
  order), and the count of waiting edits reaching the store's
  `tourDraft` before the question is asked.
  Mode "refuse": every held kind of edit changes nothing, waits for nothing
  and asks.
- `editor/editor-session-draft-question.test.ts` - the desktop: every kind
  of edit refused while the question is open, taken after each answer.
- `editor/draft-offer.test.ts` - the desktop's answers.
- `draft-shared-behaviour.test.ts` - the rule across both pages: a moved
  station plus a caption edit, a renamed tour plus a rename, a pin-text
  draft plus a drag (each kept whole by Restore; the later edit dropped and
  said on the phone, refused on the desktop), "Delete it" letting the
  phone's waiting edit through, and a property over random view / "Not now" /
  edit / Restore / "Delete it" / reopen sequences.
- `ar-edit/ar-edit-commands.test.ts` - `refusedByDraft`: each inspector edit
  refused in its words in every state of the question.
- `creator-setup.test.ts`, `ar-entry.test.ts` - the phone: the note while
  the draft is read, and the start of AR asking first.
