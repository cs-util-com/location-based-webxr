# tiny-package.ts

## Purpose

Builds a tiny splat package from made-up splats, in a browser or in Node:
the input of the splat view's check page and of the reader's tests. The zip
comes from the trainer page's own writer (`buildPackage`), so what is read
back is what that page would save.

## Public API

- `TinySplat` - `{ position, colour, radiusM, scale?, turn?, opacity? }`: one splat,
  colour 0 to 1 per channel, `opacity` 0.95 if absent. It is round, unless `scale`
  multiplies `radiusM` along its own x, y and z; `turn` is a unit
  quaternion in the PLY's order, w, x, y, z.
- `SPLAT_PROPERTIES` - the 14 float properties of a trained splat's PLY, in
  order.
- `plyOf(splats, properties = SPLAT_PROPERTIES) -> ArrayBuffer` - a binary
  little-endian PLY; leaving properties out makes a file that must be
  refused.
- `tinyPackage(plys, trainer = "gpu", line = null) -> Promise<Blob>` - one finished,
  good stretch per entry, 30 m each; `null` is a stretch without a splat,
  `"practice"` makes the placeholder file, and `line` is the walked line.

## Invariants & assumptions

- Test support only; nothing is validated. No recording, photo or place is
  in it.

## Tests

`tiny-package.test.ts`: where scale and turn go in the PLY. Used by
`src/splat-view/read-splat-package.test.ts`, which reads its packages back.
