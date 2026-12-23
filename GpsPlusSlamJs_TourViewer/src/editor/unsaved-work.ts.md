# unsaved-work.ts

## Purpose

One place for the three questions the editor page asks about work that is
not in the tour's file yet, so that a new kind of such work is answered for
all three.

## Public API

- `OpenWork`: what is under way on the page (`edit-main.ts` `openWork()`).
- `toSave(work)`: a save has something to put into the file. Asked by the
  first save's file question, a queued save, and Share and publish.
- `leavingLoses(work)`: the page asks before it closes, reloads or opens
  another tour. `toSave`, or a text kept in a field that the tour did not
  take (`EditorShell.unsaved()`).
- `holdsSave(work)`: an autosave and a resave wait: a field being typed in, a
  gesture, a delete whose Undo is still offered.

## Invariants & assumptions

- A text the tour did not take never holds a save and is nothing to save: it
  stays until the creator shortens it or gives it up, which no save can wait
  for.
- Pure: the page reads its state into `OpenWork`.

## Examples

```ts
if (leavingLoses(openWork())) event.preventDefault();
```

## Tests

`unsaved-work.test.ts`: each kind of work alone, against the three answers.
