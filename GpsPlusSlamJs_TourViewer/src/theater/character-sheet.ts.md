# character-sheet.ts

## Purpose

The sheet of a character on the page: ready voices to tap, sliders to change them, and below them how its movement is corrected. It decides nothing about the scene.

## Public API

- `createCharacterSheet(root, asks) -> { render(view | null) }` - fills `root`. `render(null)` hides it.
- `asks` - `sound(voice)`, `move(movement)`, `way(way)`, `own(isHeld)`, `undo()`, `redo()`, `close()`.
- Does not throw.

## Invariants & assumptions

- **A drag is one change.** While the finger is down only the slider and its words move; `asks.sound` is called when it lifts. A touch that the browser takes away puts the slider back.
- A slider under a finger is not moved by `render`, which runs in every frame.
- Size runs to the right as the body grows, against its number: semitones above 0 are a smaller body.
- The size follows the pitch by half until it was moved itself (`voice-settings.ts`).
- The row of ready voices is swiped. The chosen one is brought into view when the choice changes, and only then.
- "Hold to hear your own voice" uses `hold-area.ts`, so that a finger that slips off ends it.
- The name and "Done" stay where they are; the settings below them scroll where they do not fit.
- "Way to change the voice" is there for a comparison by ear and goes when one of the two is chosen (`voice/stretch.ts.md`).
- What goes wrong stands above the sheet, or beside it when the phone is held sideways: nothing moves under a finger when it comes.

## Example

```ts
const sheet = createCharacterSheet(root, director.sheet);
sheet.render(sheetView(director.getState()));
```

## Tests

- `theater-page.test.ts` - in jsdom: a tap, a drag that is one step, a touch that is taken away, the own voice while held, jumping on the strip, its mute button, the two ways, the switch and the smoothness.
- `playwright-tests/theater-voice.spec.js` - in Chromium with the real worker, at three sizes: choosing, dragging, holding, and room for the sheet, the strip and the figure.
