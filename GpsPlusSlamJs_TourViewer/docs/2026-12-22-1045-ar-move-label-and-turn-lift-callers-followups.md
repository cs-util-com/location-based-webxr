# Follow-ups: the Move button's full label, and callers for a turn and a lift in AR

## 1. Done: the Move button's full label says "the ring"

The label a screen reader speaks is "Move to the ring" (`src/object-list.ts`), as in the hint, the notes and the README. `playwright-tests/object-editing.spec.js` presses the button by that name.

## 2. A page still has to load what turns and lifts an item in AR

- **Done:** `writeArPose` (`src/ar-pose-write.ts`) takes a move, a turn or a lift, and all three have a caller: `src/ar-edit/ar-gesture-write.ts` writes what a finger did, through `editPose` in `src/object-editing.ts`. `src/authoring-settle.test.ts` ("a finger's edit of an item") runs it on the composed page.
- **Open:** no page puts the gestures on the screen yet, so a creator can still only move an item to the ring.
