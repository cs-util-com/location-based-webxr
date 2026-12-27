# last-copy.ts

## Purpose

What the page remembers of the last copy that was saved of a scene: when, and of what, so that it can say whether something was changed since.

## Public API

- `COPY_FILE` - `last-copy.json`, beside the scene in its folder.
- `LastCopy` - `{ atMs, of }`: when the file was handed over, and `contentMark` of the scene at that moment.
- `contentMark(scene, undecided, unreadIds?) -> string` - a short mark of what a copy holds: the name, those who play with their settings, the own figures they are drawn as, the takes that play, the takes nobody has decided about with where they lie, how they are cropped, their pins and what is spoken in them, the ids of takes that cannot be read and of which nothing else is known, and the script with what is typed beside it.
- `markNow(state) -> string` - the same of the scene that is open, with the takes that could not be read when it was opened, and as its file has it (`sceneToStore`). The copy is current while `page.copy.of` equals it.
- `lastCopyIn(text) -> LastCopy | null` - what a file says; `null` for anything else than a note. Never throws.

## Invariants & assumptions

- **The note stays on this phone.** The export packs only the files it knows, so it is not in the file, and an import takes none in. A scene that came from a file has no copy here until one is saved.
- **It is nothing in a scene**: `scene-list.ts` counts it to the files that the page writes itself, so an empty scene with a note is as empty as one without.
- It is written after the file has left the page and only for one that can be opened again (`scene-keeper.ts`). It says nothing of where the file is now.
- A figure that no actor of the play is drawn as does not count: it is there for an undo or for the bin. The mark of a play without own figures is what it would be if there were none at all.
- What lies in the bin does not count, as it is in no copy: emptying the bin leaves the copy current. An undo makes it current again.
- **A take that cannot be read counts**, for it goes when the scene is deleted, and the disk may give it the next time.
  - One that waits in the play counts as it was left there (`page.unread`), as if it could be read. So a copy that holds it stays current whether the disk gives it or not, and is none any more once the take was changed.
  - Of any other only the id is known (`page.unusable`). A copy that was made while it was readable, or before it is, is called changed though it may hold it: one copy too many, never one too few.
  - Once the person has it deleted it does not count any more. A copy that holds it is called changed then, too.
- The mark does not depend on the order in which a scene was put together, nor on more than six digits behind the point: a sum of seconds that was stored comes back with other last digits. It has 64 bits and the length of the text; two scenes with the same mark would hide a change and lose nothing.

## Example

```ts
const isCurrent = state.page.copy?.of === markNow(state);
```

## Tests

- `last-copy.test.ts` - what changes the mark and what does not; notes that say nothing.
- `scene-keeper.test.ts` ("the last copy of a scene") - over a reload, a rename, the bin, a file that did not leave the page or is not whole, a disk that refuses the note.
