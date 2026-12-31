# creator-codes.ts

## Purpose

The one owner of the codes while authoring (code book refactor plan
the tour viewer code book refactor plan,
M4a; the M2 milestone review's #1): the code in hand, its measurement, the
visit's sighting of it, the visit's latest sighting of every stored code,
and the levels a Finish of this page wrote. Every creator module reads and
writes these through it. Since the debug-captures plan
(the debug captures and codes in store plan,
M3a) it is a FACADE over the page's store with the same API: the tour's
codes are the tour document's (`tour-document.ts` `codes`: the code book,
`code-book.ts`, whose rules its reducers apply, and the hosted texts held
per open), the code in hand, its measurement and the sightings are the
page's (`creatorCodes`, `creator-codes-slice.ts`). It dispatches their
actions and reads their selectors, and holds no state of its own.

## Public API

- `wireCreatorCodes({ ctx, onIdsChanged? }): CreatorCodes` - `onIdsChanged`
  runs whenever the set of code ids changes (a code measured, a draft's
  codes restored), from the book's one write: the print step re-reads the
  codes then, so its numbering continues past them (follow-up F16).
- The code in hand (the one-code view today's callers need):
  - `inHand()`, `measurement()`, `sighting()`;
  - `setInHand(level, measurement)` (a measurement, or a kept stored
    reference with null), `restoreInHand(level)` (a restored draft: only into an empty
    hand, true when taken; a code changed live in this page is taken at its
    live text, `liveText`), `clearInHand()` (a new print size);
  - `setSighting(sighting)`; `forgetSightings(levelId)` -
    a size adoption: that code's stored-code sighting goes, and the visit's
    sighting if it is that code's.
- Per code:
  - `hasStoredPose(levelId)` - in hand, in the book with a saved pose, or
    in the open tour with a geo (the book since the M4 milestone review
    #1: a code this page measured and another code then took the hand
    from stays a reference, never re-measured in a later visit);
    `savedText(levelId)` - the book's saved level text, null when the
    book does not hold the code;
  - `references()` - every code's stored pose, each code once: the code
    in hand first, then the book's other codes at their saved pose (the
    pose the next Finish writes, which replaces a hosted one; M4e - the
    summary and the object list missed a code measured before the one in
    hand), then the tour's others (geo null for a level without one);
    `storedPoses()` - the ones that read, same order.
  - A re-mint outside a settle's step is `saveLevel(level)` (the
    automatic code spots' undo and confirmation; code book plan M5d
    removed `remint`, which did the same).
  - `applySettle(batch, levels, what, kept?)` - the settle's re-minted
    codes with its moves as ONE change of the document (`kept`: where its
    undo leads, `creator-document.ts`): the
    batch's `commit`, the hand taking a code's new text only if it held
    that code (as `saveLevel`), heard by `onIdsChanged` as one change.
    Returns the document's change, or null for no step.
  - An undo or a redo that changed the saved text of a code (a settle's
    step) makes the hand let go of that code, its measurement with it
    (`handReleased`, from a listener on the document): the hand's text
    wins at every change of the book, so it would otherwise put the
    text back at the next one. The book's own measurement of the code
    stays; a hand on a code the step did not change is kept.
  - A redo of that step puts the improved text back but NOT the hand
    (intended): the undo let the hand go, the step keeps the codes'
    texts only, and a redo never re-takes a code the creator no longer
    holds (pinned in `authoring-settle.test.ts`, "restores the improved
    text at a redo of the settle, but not the hand").
  - After such an undo the code keeps its BOOK measurement (the step
    holds the texts only, and `handReleased` drops the hand's): it still
    counts as changed live (`code-book.ts`'s `changedLive`), so a restored
    draft's text for it does not win, and `visitCodes` still lists it for
    the visit that measured it (a settle redone after a failed Finish
    reads it). Pinned in `authoring-settle.test.ts`, "keeps the code's
    book measurement after an undo of the settle, and the visit still
    lists it".
- The book of codes a Finish writes (M4c-1, `code-book.ts`):
  - `toWrite()` - every code this page took whose saved text differs from
    what the zip the Finish rebuilds from holds (the last Finish's text,
    else the hosted one from `ctx.currentLevelTexts`), in the order the
    codes were first taken; a stored code kept unchanged is not written;
  - `finished(written)` - a Finish wrote these: each is saved, and its
    text is what the next Finish builds on;
  - `ids()` - every code in the book, in the order first taken (M4d: the
    print panel's reprint warning counts them);
  - `numbering()` - the one order every label uses ("Code 2", M5b): the
    open tour's codes in the tour's order, then this page's, in the order
    taken - never moved by the hand (the summary sorts by it, the refused
    line names its code by it);
  - `notHosted()` - what the draft keeps: every code whose saved text the
    HOSTED zip does not hold yet, a Finish's among them;
  - `inFile()` - the text the newest file holds for each code, by id: what a
    delivered Finish marks in the draft;
  - `dropMeasurement(levelId)` - a code not in hand is measured again (a
    new print size, M4c-3): its measurement is dropped and its saved text
    falls back to the zip's;
  - `restoreLevels(levels)` - a restored draft's codes, in its order, saved
    and taken as references; a code changed live keeps its live text.
- The visit's stored-code sightings: `noteStoredSighting(levelId, visit,
sighting)` keeps the latest per code; `storedSightings()` lists them (the
  visit log reads them).
- `endVisit()` - the visit's sightings go (the stored codes' and the code
  in hand's); `reset()` - a tour closed: the book, the levels its
  Finishes wrote and the code in hand with its measurement go (the
  creator setup's `resetFinishStep` calls it first).

## Invariants & assumptions

- **One writer** (M5d-2, then M3a): only this module dispatches the codes'
  actions; the store is reached through `ctx.store`. The composed tests
  reach the codes through `CreatorSetup.codes`. The close reaches them
  through `reset()`.
- **The code in hand's text wins for its own code**: every change of the
  book names the hand after it, and the document's reducer ends in
  `withHand`, which puts the hand's text back when a change replaced it (a
  dropped measurement). The book therefore always holds the code in hand,
  and reads never write.
- **`onIdsChanged` is heard exactly when a code joins** (`changeBook`:
  the ids before and after the dispatch), never for a new text of a known
  code and not at a tour's close (`reset` empties the book outside it).
- The hosted texts are the store's (`ctx.currentLevelTexts` is a view of
  them): read as they stand at each call, as before the move. So are the
  open tour's parsed levels (plan M3b, `hostedLevels`; `ctx.currentLevels`
  is a view of them): `numbering()`, `references()` and `hasStoredPose()`
  read the store, never a session field, so the hosted levels are held
  once.
- **A draft's newer text takes a hand that only KEPT its code** (PR #568
  review): `restoreLevels` moves the hand to the draft's text when the
  page changed that code in no live way (`liveText` null), before
  the change; a hand with live work keeps it. (M5d-2 had kept the older
  rule, under which the hand's kept text always won.)
- **`measurement()` is the HAND's**, not the book entry's: a code taken as
  a stored reference has none, even when the book keeps an earlier
  visit's measurement of it (the M5d-2 review's #2; the settle's size and
  its re-mint read it without a visit filter).
- A new print size (`clearInHand`) drops the code's measurement and puts
  its saved text back to the zip's.
- `reset()` leaves the visit's sightings to `endVisit`: a tour cannot close
  inside a visit (scan-to-open never switches tours, and the open controls
  sit outside the AR overlay).
- A stored code's sighting is tagged with its visit; the visit log reads
  only its own visit's, and `endVisit` empties the map anyway.
- No I/O: every method is synchronous and total (a dispatch is).

## Examples

```ts
const codes = wireCreatorCodes({ ctx });
codes.setInHand(level, measurement);
codes.saveLevel(remintedLevel); // the settle's re-mint, measurement kept
```

## Tests

`creator-codes.test.ts` (the code in hand, its measurement and sighting;
the hand's own measurement against the book's; a null level's empty
hand; the draft restore into an empty hand, at a live text and over a code
only kept at its hosted pose; the hand's text over a draft's; the re-mint;
the close; stored poses, the references' order, the visit's sightings;
and the characterization pinned before the codes move into the store
(plan 2026-10-20-1159 M3a): the hand's text winning in the book (an
example and a property), live work winning over both restores (a
property), the two baselines kept apart, the hosted texts read lazily
(levels arriving late, a failed level read, a Finish taking them in), what
a visit's end and a tour's close clear, the visit's codes and
`measuredIn`, and `onIdsChanged` heard exactly when a code joins (examples
and a property)), all unchanged through the move; a settle's codes as one
step, its undo letting the hand go of the code it took back and keeping a
hand of another code (plan M3b).
`creator-codes-store.property.test.ts` - every observable of the facade
(the hand, its measurement and sighting, the ids, the numbering, the
references, both baselines, the sightings, the visit's codes, each code's
text, membership, stored pose and `measuredIn`, the hosted texts and
whether they are unreadable, `restoreInHand`'s answer, the notices)
against the module as it was (`test-support/creator-codes-reference.ts`),
after every step of any sequence of the page's calls - the tour
document's own opens, closes, edits and undos, and later opens whose
predecessors answer late, among them; seen red against a broken
`withHand`, a stored sighting put first, and the hosted levels' session
guard removed. With settles among the steps (plan M3b) too, compared the
same way (seen red with the hand not following its own code) - but
without an undo, which the module as it was cannot express (it held no
history); the settle's undo is a property of its own on the store
alone, for any book, hand and settle: each code's text from before the
settle back, the hand let go of a code the undo changed and kept on any
other (seen red with the undo's codes not applied, and with the hand not
released). Composed, through `wireCreatorSetup`: every creator suite, and
the sampled mutants (`scripts/fixtures/creator-setup.mutants.json`) whose
text moved here.
