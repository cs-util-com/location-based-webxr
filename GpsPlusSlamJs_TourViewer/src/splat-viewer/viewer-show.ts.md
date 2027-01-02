# viewer-show.ts

## Purpose

An opened walk in motion: the frames, the camera, the walk by itself, the
leaps behind the cover, the fading of the stretches and their loading.

## Public API

- `startShow(deps) -> Show` - runs until `dispose()`. Throws where the stage
  cannot be made. `path` is null for a file without a line, whose stretches are
  shown from outside. It counts as null from the moment the store drops the
  line (`pieces: null`).
  - `wake()` - something changed that a frame should show.
  - `pause()` - the tab was hidden or is seen again.
  - `repaint()` - the window or its colours changed.
  - `stage` - for the log.
  - `shown()` - the view in the picture, its angles and the splats held, for
    `free-hands.ts`; null before the first picture.

## Invariants & assumptions

- **It draws only while something moves**, loads or waits, and asks for one
  frame at a time: the splat renderer asks for frames from inside one, which
  would double them without end.
- The cover opens only after two frames in a row held the stretch, sorted for
  this view: the first frames after loading are empty, and those after a leap
  are sorted for the old place.
- A stretch that is loaded and does not come into the picture within the load
  limit of seen time stops the page (`stuck`). Time in which the tab is hidden
  does not count.
- **The camera never glides across a gap:** while the cover is closed it is
  where the person is at once, also when a stretch is refused behind it and they
  are put elsewhere.
- A frame moves the camera by at most a quarter of a second, however long it
  took.
- **Off the walk** (`free` in the store) the camera follows the hands' view, and
  every held stretch is in the picture, not only the one stood in. The nearest
  metre of the walk goes into the store after each step, so that the stretches
  round the person are held. Back on the walk, the view there fades into the
  walk's; both start from the picture there is.
- **The measured lines** of a stretch are in the picture while at least half of its splat is,
  unless the store hides them (`linesHidden`).
- With reduced motion nothing glides: a new view every 2.5 m, every 2.2 s.
- A walk by itself starts slowly and slows down where the view turns
  (`paceAt`).

## Example

```ts
const show = startShow({ store, file, path, hands, cover, log, ...rest });
show.repaint();
```

## Tests

`walk-opening.test.ts` with a stand-in for the stage,
`playwright-tests/splat-open-saved.spec.js` with the real one. Which stretches are
loaded is `stretch-loader.test.ts`'s, how the camera moves `camera-ease.test.ts`'s.
