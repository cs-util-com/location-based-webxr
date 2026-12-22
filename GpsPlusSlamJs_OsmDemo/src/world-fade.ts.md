# `world-fade.ts`

## Purpose

The cross-fade at the switch between the city and the globe (`world=zoom`):
the two draw sky, haze and the city's edge each their own way, so a cut
between them changed all three in one frame. The old view's last picture is
copied from the canvas and drawn over the new view's frames, from whole to
nothing, then freed.

## Public API

- `WORLD_FADE.durationMs`: the fade's time, 250 ms.
- `createWorldFade(renderer, durationMs?): WorldFade`, for a renderer with
  `autoClear`, `getRenderTarget`, `setRenderTarget`, `getDrawingBufferSize`,
  `copyFramebufferToTexture`, `render` and `compile`.
- `WorldFade`:
  - `prepare()`: compiles the picture's program for the canvas, no draw (so
    the first fade frame builds nothing).
  - `keep()`: copies the canvas's picture now, at the drawing buffer's size;
    a later `keep()` replaces it.
  - `start(atMs)`: starts the fade of the kept picture; false without one.
  - `draw(atMs)`: draws it over the canvas with opacity `1 - t`; at the
    fade's end frees it and returns false.
  - `fading()`, `dispose()` (frees picture, material and quad).

## Invariants & assumptions

- It draws onto the canvas (target null) without clearing, and puts the
  renderer's target and `autoClear` back.
- The picture is drawn as it was read: no tone mapping or colour conversion
  a second time.
- **The length.** Swept at 250, 400 and 600 ms on the way out and back, on a
  laptop (New York link, headless Chrome): the camera goes on moving under
  the kept picture, so every length shows the buildings twice for a moment;
  400 and 600 ms kept that double picture through several frames, 250 ms the
  least, and it still softens the change of sky and haze.

## Examples

```ts
const fade = createWorldFade(renderer);
fade.keep(); // in the old view's last frame
fade.start(nowMs); // with the new view's first frame
if (!fade.draw(nowMs)) {
  /* the fade ended, its picture is freed */
}
```

## Tests

- `world-fade.test.ts`: the copy at the drawing size onto the canvas's own
  target; the opacity from whole to nothing over its time; the end frees
  the picture; no start without a picture; dispose mid-fade frees picture and
  material; the program compiled without a draw; the default time. A fake
  renderer.
- Its use in the switch: `world-trial.test.ts` ("the switch to the globe and
  back").

No test data required.
