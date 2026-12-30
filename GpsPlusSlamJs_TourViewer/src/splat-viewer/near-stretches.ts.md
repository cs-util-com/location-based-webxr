# near-stretches.ts

## Purpose

Which stretches of a walk are held at once, in the order they are
loaded, and how much of each is seen from a place on the walk.

## Public API

- `stretchesToHold(stretches, atM, keep, held?) -> number[]` - at most `keep`
  numbers, the first one to load first. `stretches` are the ones that can be
  shown, in the order of the walk, `held` the numbers loaded now.
- `opacityAt(stretch, atM, off) -> 0..1` - for `SplatLayer.setOpacity`; `off` is how far
  the view has left the walk.
- `KEPT_STRETCHES` - the most held at once: 2 on a phone, 5 on a computer, 2
  beside a trainer that is only held (`besideTrainer`).
  The page's address can ask for another number (`?stretches=N`).
- `SEAM_M` - 2: metres before and after a seam in which both are seen.

## Invariants & assumptions

- **2 on a phone is a guess to start with.** It is the least that lets a
  person walk over a seam without a stop. A saved stretch of 60 MB takes
  about 38 MB in the page and as much on the graphics card
  (`splat-layer.ts.md`, "Memory"), and no phone was tried. 5 on a computer
  holds a whole walk of the usual length.
- **2 beside a held trainer, on any device:** it keeps its photos and its model on the
  same graphics card. What both together take was not measured.
- **The stretch at a metre is `stretchAt`'s** (`splat-package-format.ts`), as it
  is for where the person stands. Two rules would hold another stretch than the
  one the page waits for.
- Just behind a seam the stretch that was left counts before the next one, if
  it is loaded: it is still in the picture.
- **The stretch stood in is always seen whole.** The other one fades in on top
  of it before the seam and the old one fades out behind it. Two half clear
  stretches at the seam would let the sky shine through both.
- A trained stretch keeps splats up to about 30 m past its own ends, so it
  needs no neighbour to fill the distance. A made-up one that ends where its
  walk ends shows sky there.

## Example

```ts
for (const n of stretchesToHold(usable, 31, 2, [1])) await load(n); // 2, 1
layer.setOpacity(1, opacityAt(first, 31, 0)); // 0.5
```

## Tests

`near-stretches.test.ts`: the order, a seam just crossed, a missing stretch,
the fade, and a property: what is seen is held. That the one stood in comes
first, whatever the lengths, is a property in `viewer-slice.property.test.ts`.
