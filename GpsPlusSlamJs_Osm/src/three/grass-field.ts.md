# `grass-field.ts`

## Purpose

Grass near the camera in one draw call: upright cards of two triangles, on which the
fragment shader draws the single blades.

## Public API

- `new GrassField(parent)`: adds its mesh to `parent` (east is x, north is -z, metres).
  - `setCover(cover, shift?)`: where grass grows (`../mesh/grass-cover.ts`). The same cover
    again only moves it; undefined grows nothing.
  - `setHeights(field)`: the ground as it is drawn; undefined is flat.
  - `setColours(tint, weights?)`: the ground tint's palette, mixed like the ground's.
  - `setOffset(east, north)`: the place of the parent's origin on the Earth.
  - `follow(camera, isWanted)`: once a frame before the draw.
  - `advance(seconds)`: the wind's clock.
  - `moves`: whether wind can be seen, for a page that draws on demand.
  - `drawn`: cards and triangles of the last frame.
  - `dispose()`.
- `GRASS_RINGS`, `GRASS_REACH_M` (92), `GRASS_PERIOD_M`, `GRASS_FRAME_MS` (50), and the pure
  parts `ringSquares`, `grassColours`, `grassHeights`, `grassMaterial`.

A shader chunk that three.js renamed throws when the material is compiled.

## How it works

- **Nothing is placed on the processor.** Every card owns a square of a grid that moves
  with the eye in whole steps. The vertex shader looks up kind and room there, the height
  of the ground, and folds the card away where nothing grows. A walk uploads nothing.
- **Five rings,** each twice as coarse as the one inside it. A ring grows where the finer
  one ends and shrinks into the ground before its own reach, so no line is seen.
- **The blades** are drawn by the fragment shader: about 17 on a card, nearly half of them
  a low undergrowth that hides the ground. There are fine and broad tufts, ears, straw and,
  in patches near the eye, white, yellow and violet flowers.
- **The colour is the ground's,** lit by the ground's own normal, and the contrast of the
  blades fades with the distance: far off grass and ground are one.
- **Wind:** gusts that travel over the meadow, and a small sway of each blade.

## Invariants & assumptions

- **A card is as wide as it has room,** so nothing hangs over a kerb or through a wall.
  Tall grass is lower beside a path.
- **The same tuft at every visit:** all chance comes from the card's place on the Earth,
  counted modulo `GRASS_PERIOD_M`, a whole number of every ring's steps.
- **The height is that of the drawn triangles,** split from south-west to north-east like
  the terrain mesh, not of a smooth surface: a lawn is lower than the two differ.
- **From above there is none:** between 9 and 24 m over the ground it shrinks away, as
  only rows of cards would be seen. From higher up the ground's paint is all there is.
- **A lawn does not move and asks for no frame.** Where nothing grows within reach nothing
  is drawn. That is looked up again every 4 m.
- It casts no shadow, has no part in the ambient occlusion pass (which cannot run its
  shader) and cannot be picked.
- **Cost:** one draw call, about 37,800 triangles, 0.6 MB for the cover and 0.6 MB for the
  heights. Unmeasured on a phone. Fewer or coarser rings are the first thing to cut.

## Tests

- `grass-field.test.ts`: the rings, colours, heights, shader anchors, when it is drawn and
  moves, freed textures. That the program compiles is not tested: it needs a GPU.
- `grass-field.property.test.ts`: the offset for any place on the Earth.
