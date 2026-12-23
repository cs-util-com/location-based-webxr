# `story.ts`

**Purpose:** what happens in the square, scene by scene, and what the reader's
hand does there.

## Public API

- `createStory({ stage, phone, isStill }): Story`
  - `enter(name)`: starts a scene; the scene that is on already is left alone.
  - `act()`: the button was clicked.
  - `startWalking(): boolean`, `stopWalking()`: for as long as the button is
    held; false when this scene does not walk.
  - `grab()`, `letGo()`, `turn(pixels)`, `settle()`: turning the phone.
  - `jerk()`: makes the tracking slip, only where that is the subject.

Nothing here throws.

## Invariants & assumptions

- **An object is corrected only while it and its new place are out of view**, as
  the text says. That holds for the button, the finger and the keys.
- After a printed code is read, the object appears where it belongs.
- Every scene plays once by itself and stops when the reader takes over.
- Every scene is a new run; whatever an older run still waits for does nothing.
- Without motion nothing plays by itself and every move is at its end at once.
- The movements are written by hand; nothing here computes an alignment.

## Example

```ts
const story = createStory({ stage, phone, isStill: () => false });
story.enter("slip");
```

## Tests

`story.test.ts`: the correction out of view, the code, the jerk, the walk with
and without motion, a scene that plays and stops for the reader, and a scene
that is left early.
