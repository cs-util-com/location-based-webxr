# `measuring/measuring-hud.ts`

## Purpose

The controls of the measuring mode: crosshair and ring, one instruction, the shutter with Undo and one quiet action, a card, and Done.

## Public API

- `createMeasuringHud(app, handlers): MeasuringHud`: adds `#measuring` and `#measuring-picture` to `app`, the element an AR session shows over the camera.
  - `render(model)`: draws `HudModel`; null hides everything.
  - `play(effect)`: a short movement for `shot`, `point-set` or `not-yet`.
  - `dispose()`: removes everything.
- `HudHandlers`: `onShutter`, `onUndo`, `onExtra`, `onDone`, `onCard(action)`, `onPicture(x, y)`.

## Invariants and assumptions

- It draws and reports presses, nothing else. What a press means is decided in `wire-measuring.ts`.
- **A press on a button is never also a tap on the picture.** The picture is an element of its own under all controls (`styles/measuring.css`), and no `select` event of the AR session is used.
- `data-measuring` on `app` hides the recording controls by CSS, so they come back in the state they were in.
- The middle of the sight is the middle of the screen, which is where `centreRay` aims.
- Texts and cards are written only when they change: a live region speaks up at each write, and a button that is drawn again would go away under a finger.
- All text is set as text, never as markup.

## Example

```ts
const hud = createMeasuringHud(app, handlers);
hud.render(model);
```

## Tests

Through `wire-measuring.test.ts` and `main.measuring-wiring.test.ts`.
