# cast-stage.ts

## Purpose

Draws figures side by side, all to one scale (`cast-fit.ts`), with their names below.

## Public API

- `createCastStage(root, { show, onTap? }) -> { draw(all), focus(actorId), retry(), resize(actorId, tallM) }` - `show` gives an image its picture (`scene-picture.ts`). With `onTap` each figure is a button.

## Invariants & assumptions

- All feet stand on one line, however long a name is.
- It fits again when a picture arrives and when `root` changes its size. Until a picture is there its width is guessed.
- A picture is asked for once, not again for another height or neck. One that could not be had is asked for again after `retry()`, which the page calls when the stage is seen again.

## Example

```ts
stage.draw(view.stage);
```

## Tests

- `cast-page.test.ts`; sizes in `playwright-tests/theater-cast.spec.js`.
