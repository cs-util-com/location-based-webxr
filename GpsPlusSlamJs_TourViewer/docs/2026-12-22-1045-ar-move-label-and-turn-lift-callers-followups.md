# Follow-ups: the Move button's full label, and callers for a turn and a lift in AR

## 1. The Move button's full label still says "reticle"

- **What:** in AR the object list shows a compact "Move" button. Its full label, which a screen reader speaks, is "Move to the reticle" (`src/object-list.ts`). The hint, the notes and the README call the same target "the ring".
- **Proposal:** change the label to "Move to the ring", and pin it with a test that reads the button by its accessible name.
- **Why it is not done now:** the button works and both words mean the same target. It is a wording fix, not a fault.

## 2. Nothing in the app turns or lifts an item in AR yet

- **What:** `writeArPose` (`src/ar-pose-write.ts`) takes a move, a turn or a lift. The app only asks for moves. The turn and the lift are covered by `src/ar-pose-write.property.test.ts` alone.
- **Why they are there:** the module is the one writer of a pose from AR. The three changes share the rules for the alignment, the facing and an item without a placement, so the property test checks them together before a control is built on them.
- **Proposal:** the first AR control that turns or lifts an item calls `writeArPose` and brings its own test. If no such control is built, narrow the change to `{ to }` and remove the two branches with their test cases.
