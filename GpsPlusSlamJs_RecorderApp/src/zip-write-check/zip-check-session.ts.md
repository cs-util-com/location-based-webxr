# `zip-check-session.ts`

## Purpose

The three actions of `zip-write-check.html` (make, add, check) with their side effects: the file, the permission and the kept notes.

## Public API

- `createZipCheckSession({ store, kept, pickFile, now, wait })` gives `restore`, `make(mb, 'pick' | 'same')`, `add`, `check`, `nextRound`, `startAgain`.
- None of them rejects: an error ends as the state's `message`. A write that fails is noted as failed and can still be checked.

## Invariants

- **Each part of a write is noted, and the note is on disk, before that part begins.** When the start cannot be noted, nothing is written and the round does not count.
- The append under test is the framework's `appendEntriesToZipFile`, unchanged. It gets a handle that passes every call on and only reports when `createWritable` has returned (part 2) and when `close` is about to run (part 3).
- **"Old and whole", "broken" and "gone" are final only when the file stands still:** its size and time are the same 5 seconds after the check. Until then the check is repeated, because the browser can begin and finish its copy after the page is gone. Only the whole new file is final at once: nothing more is written then.
- `make` writes an empty zip and adds the blocks with the same append.
- Permission is asked first in each action, while the click still allows it.
- Kept values are checked for their shape; anything else starts the page fresh.

## Tests

`zip-check-session.test.ts`: a page that dies in each of the three parts and is opened again, a finished write followed by a cut one, the notes before each part, a store that fails, a write that fails, a file that is still being written, an old file that is written over only after it was read, one that stays broken, a refused permission, an unreadable kept state.
