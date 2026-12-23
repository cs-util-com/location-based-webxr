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
- A second made-up package has two stretches of one long thin splat each,
  equal but for the turn: a red one lying along x, a blue one turned upright
  by 90 degrees about z.
- Opening a file replaces the one before it: the layer is disposed and made
  anew, and what is left of the old opening ends without effect.
- One stretch after the other is read, added and marked in the store
  (`splat-view-slice.ts`). The page and the layer's shown stretches follow
  the store.
- It renders on demand, when the layer asks.

For the browser test: `#state[data-state]` is the file's status (`none`
before the first), `#view[data-drawn]` the stretches a frame has held,
`#stats` the layer's stats as JSON. The canvas keeps its picture
(`preserveDrawingBuffer`) so that the test can read it.

## Tests

`playwright-tests/splat-view-check.spec.js`.
