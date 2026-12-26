# sheet-editor.ts

## Purpose

Changes how a character sounds and moves, from its open sheet. Each change is one step of the scene, written at once and heard or seen as soon as it is made.

## Public API

- `createSheetEditor(options) -> SheetEditor`. The director makes it and passes most of it on as `director.sheet`.
- `open()` - the sheet of the character at hand; its takes begin to play. `close()` - and they stop.
- `sound(voice)` - how the character sounds from here on, in all of its takes. The voice it has already is tried again when it could not be made: a tap on the chosen ready voice does that.
- `move(movement)` - how its movement is corrected from here on, in all of its takes.
- `way(way)` - in which of two ways every changed voice is made from here on, for all characters and until the page is closed. It is no step of the scene.
- `own(isHeld)` - its own voice is heard while a finger holds. It ends too when the character gets another voice, by a choice, an undo or a failure: the button that is held may be disabled then, and may not hear the finger go.
- `failed(actorId, voice, error)` - the player says that a voice could not be made.
- None throws.

## Invariants & assumptions

- **The sheet plays.** Opening it begins a loop over the takes of its character from the play head, and a change goes on with it when it was paused: a voice can only be chosen by ear.
- A change that comes to nothing makes no step and no write.
- **A failure takes back only the choice that caused it.** When the voice that failed is the last change, that change is withdrawn, which leaves nothing to redo, and the sheet says that the voice before it is still heard. A voice that came with the scene stays in the scene, for another phone may be able to make it; the sheet says that it is heard as it was spoken, in all of its takes.
- A voice that cannot be made in way A is never taken out of the scene: it may be the way that failed and not the choice.
- A failure does not hide why a take was cut off. It is logged at once and said with the next step (`warnedLater`).

## Example

```ts
director.act("open sheet");
director.sheet.sound(withPitch(voice, 4));
```

## Tests

- `theater-director.test.ts` - through the whole flow, on the scene's real files: choosing, undo, a failure of each kind, tracking and AR that end, the last take that is dropped.
