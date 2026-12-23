# splat-view-check.ts

## Purpose

The script of the splat view's test page (`splat-view-check.html`): opens a
splat package, a tiny one built in the page or a picked file, through
`src/splat-view/read-splat-package.ts` and draws it through
`src/splat-view/splat-layer.ts`.

## Behaviour

- The tiny package has two stretches of 300 splats: a red cluster right of,
  above and beyond the origin, a blue one left of, below and beyond it. It
  comes from the trainer page's own writer (`tiny-package.ts`).
- A second made-up package has three stretches of one long thin splat each,
  equal but for the turn: a red one lying along x, a blue one turned upright
  by 90 degrees about z, a green one turned by 30, its right end up.
- The picture fills the window, with at most 2 pixels per CSS pixel (one
  pick; the numbers say how many pixels it has).
- Opening a file replaces the one before it: the layer is disposed and made
  anew, and what is left of the old opening ends without effect.
- One stretch after the other is read, added and marked in the store
  (`splat-view-slice.ts`). The page and the layer's shown stretches follow
  the store.
- It renders on demand, when the layer asks. With `?turn=1` it renders every
  frame: the camera stands on the walked line, at the height the recording's
  camera had there, in the middle of the loaded stretches, and turns once in
  24 s. A file without a line, or with a damaged one, is seen from 3 m before
  the origin, and the numbers say which of the two it is.
- `?stretches=N` loads the first N stretches of any file; the others are
  never taken out of it.
- **The numbers** (`view-measure.ts`), once a second: the device, the file's
  size and version, the splats shown, per stretch how long it took to read
  and to be in the picture, and with `?turn=1` the frames per second. The
  rate starts anew once the last stretch is in the picture, so its lowest
  figure is of the whole picture and not of the loading, and when the page
  was hidden. They are measurements nothing acts on, so they are not in the
  store. "Copy the numbers" copies the same text; where the browser refuses,
  the text is selected and the page says so.

For the browser test: `#state[data-state]` is the file's status (`none`
before the first), `#view[data-drawn]` the stretches a frame has held,
`#stats` the layer's stats as JSON, `#numbers` the text to copy. The canvas keeps its picture
(`preserveDrawingBuffer`) so that the test can read it, but not with
`?turn=1`, where the copy of every frame would lower the rate.

## Tests

`playwright-tests/splat-view-check.spec.js`; the numbers' rules in
`view-measure.test.ts`.
